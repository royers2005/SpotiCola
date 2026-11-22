// App Android "SpotiCola Local" (android-tv/): descarga del APK, versión para la autoactualización
// y búsqueda automática del servidor en la red local por UDP.
import dgram from 'node:dgram';
import {createHash} from 'node:crypto';
import {createReadStream, readFileSync, statSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {join} from 'node:path';
import {inflateRawSync} from 'node:zlib';

export const DISCOVERY_PORT = 41235;
export const DISCOVERY_MESSAGE = 'SPOTICOLA_DISCOVER';
const APP_DIR = join(import.meta.dirname, 'public', 'app');
const APK_FILE = join(APP_DIR, 'spoticola-local.apk');
let cache = null; // solo se guarda la info de un APK existente (clave: tamaño + fecha)

// ---------- Búsqueda automática (Discovery.java) ----------
// La app envía "SPOTICOLA_DISCOVER" por difusión UDP; se responde {"app":"spoticola","url":...}.
const lan = () => Object.values(networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal);
const toInt = ip => ip.split('.').reduce((a, b) => ((a << 8) + Number(b)) >>> 0, 0);
function ipFor(remote) {
  const r = toInt(remote.replace(/^::ffff:/, ''));
  const all = lan();
  const hit = all.find(n => { const m = toInt(n.netmask); return ((toInt(n.address) & m) >>> 0) === ((r & m) >>> 0); });
  return (hit || all[0] || {address: '127.0.0.1'}).address;
}

export function startDiscovery({port = DISCOVERY_PORT, httpPort = 3217, publicUrl} = {}) {
  const fixed = publicUrl ? new URL(publicUrl).origin : null;
  const socket = dgram.createSocket({type: 'udp4', reuseAddr: true});
  socket.on('message', (msg, rinfo) => {
    if (msg.length > 64 || msg.toString().trim() !== DISCOVERY_MESSAGE) return;
    const url = fixed || `http://${ipFor(rinfo.address)}:${httpPort}`;
    socket.send(Buffer.from(JSON.stringify({app: 'spoticola', url, name: 'SpotiCola'})), rinfo.port, rinfo.address);
  });
  socket.on('error', e => console.warn(`Búsqueda automática de la app desactivada (UDP ${port}): ${e.message}`));
  socket.bind(port);
  return {socket, close: () => new Promise(done => { try { socket.close(done); } catch { done(); } })};
}

// ---------- Versión leída del propio APK ----------
function zipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip inválido');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString('utf8', p + 46, p + 46 + nlen) === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : inflateRawSync(data);
    }
    p += 46 + nlen + elen + clen;
  }
  throw new Error(wanted + ' no está en el APK');
}

// versionCode y versionName del AndroidManifest.xml binario (AXML).
function manifestVersion(x) {
  let strings = [], p = x.readUInt16LE(2);
  const out = {};
  while (p + 8 <= x.length) {
    const type = x.readUInt16LE(p), hsize = x.readUInt16LE(p + 2), size = x.readUInt32LE(p + 4);
    if (size < 8) break;
    if (type === 0x0001) {
      const cnt = x.readUInt32LE(p + 8), utf8 = (x.readUInt32LE(p + 16) & 0x100) !== 0, base = p + x.readUInt32LE(p + 20);
      strings = [];
      for (let i = 0; i < cnt; i++) {
        let q = base + x.readUInt32LE(p + hsize + i * 4);
        if (utf8) {
          q += (x[q] & 0x80) ? 2 : 1;
          let len = x[q]; if (len & 0x80) { len = ((len & 0x7f) << 8) | x[q + 1]; q += 2; } else q += 1;
          strings.push(x.toString('utf8', q, q + len));
        } else {
          let len = x.readUInt16LE(q); if (len & 0x8000) { len = ((len & 0x7fff) << 16) | x.readUInt16LE(q + 2); q += 4; } else q += 2;
          strings.push(x.toString('utf16le', q, q + len * 2));
        }
      }
    } else if (type === 0x0102 && strings[x.readUInt32LE(p + 20)] === 'manifest') {
      const aStart = x.readUInt16LE(p + 24), aSize = x.readUInt16LE(p + 26), aCount = x.readUInt16LE(p + 28);
      for (let i = 0; i < aCount; i++) {
        const a = p + hsize + aStart + i * aSize, an = strings[x.readUInt32LE(a + 4)];
        const raw = x.readInt32LE(a + 8), dtype = x[a + 15], data = x.readUInt32LE(a + 16);
        if (an === 'versionCode') out.versionCode = data;
        if (an === 'versionName') out.versionName = raw >= 0 ? strings[raw] : (dtype === 3 ? strings[data] : String(data));
      }
      return out;
    }
    p += size;
  }
  return out;
}

export function apkInfo(file = APK_FILE) {
  let st;
  try { st = statSync(file); } catch { return null; }
  if (!st.isFile()) return null;
  const key = file + ':' + st.size + ':' + st.mtimeMs;
  if (cache?.key === key) return cache.info;
  const buf = readFileSync(file);
  const info = {versionCode: 0, versionName: '', size: st.size, sha256: createHash('sha256').update(buf).digest('hex'), builtAt: st.mtime.toISOString()};
  try { Object.assign(info, manifestVersion(zipEntry(buf, 'AndroidManifest.xml'))); }
  catch { try { Object.assign(info, JSON.parse(readFileSync(join(APP_DIR, 'version.json'), 'utf8'))); } catch {} }
  info.size = st.size; // version.json no debe pisar los datos del archivo
  cache = {key, info};
  return info;
}

// ---------- Rutas HTTP ----------
// GET|HEAD /apk              -> descarga public/app/spoticola-local.apk (404 en español si falta)
// GET|HEAD /api/app/version  -> {versionCode, versionName, size, sha256, builtAt, url}
export function handleApkRoute(req, res) {
  const path = new URL(req.url, 'http://x').pathname;
  if (path !== '/apk' && path !== '/api/app/version') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8'});
    res.end('Método no permitido.');
    return true;
  }
  const info = apkInfo();
  if (path === '/api/app/version') {
    const body = JSON.stringify(info ? {...info, url: '/apk?v=' + info.sha256.slice(0, 12)} : {versionCode: 0, versionName: '', url: '/apk'});
    res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }
  if (!info) {
    res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end('La app de Android todavía no fue compilada (falta public/app/spoticola-local.apk).');
    return true;
  }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': 'attachment; filename="spoticola-local.apk"',
    'Content-Length': info.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = createReadStream(APK_FILE);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}
