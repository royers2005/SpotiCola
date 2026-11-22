import {searchYouTubeMusic} from './ytmusic.mjs';
import {inviteOrigin} from './network.mjs';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,existsSync,mkdirSync,writeFileSync,createReadStream,createWriteStream,statSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import worker,{passwordRecord,MEDIA_QUOTA,MEDIA_MAX_FILE} from './dist/server/index.js';
export function database(file=':memory:'){
 const sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS _local_migrations(name TEXT PRIMARY KEY)');
 for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())if(!sql.prepare('SELECT name FROM _local_migrations WHERE name=?').get(name)){sql.exec('BEGIN');try{sql.exec(readFileSync('drizzle/'+name,'utf8'));sql.prepare('INSERT INTO _local_migrations VALUES(?)').run(name);sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}
 return {prepare(q){return {bind(...v){return {async first(){return sql.prepare(q).get(...v)||null},async all(){return {results:sql.prepare(q).all(...v)}},async run(){return sql.prepare(q).run(...v)}}}}}};
}

// --- Avisos en tiempo real (SSE) ---
// Los eventos solo dicen "cambió algo"; el cliente vuelve a pedir el estado por la ruta normal, que aplica los permisos.
export function createLive({DB,heartbeatMs=25000,recheckEvery=2,maxTotal=2000,maxPerKey=300}={}){
 const channels=new Map();let total=0;
 const send=(res,event)=>{try{res.write(`event: ${event}\ndata: {}\n\n`)}catch{}};
 function publish(key,event){for(const conn of channels.get(key)||[])send(conn.res,event)}
 async function broadcast(keys){for(const key of keys){const [type,id]=key.split(':');publish(key,type);if(type==='room'){try{for(const s of (await DB.prepare('SELECT id FROM screens WHERE room_id=?').bind(id).all()).results)publish('screen:'+s.id,'room')}catch{}}}}
 function open(req,res,key,recheck){
  const set=channels.get(key)||new Set();if(total>=maxTotal||set.size>=maxPerKey){res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'30'});res.end(JSON.stringify({error:'Demasiadas conexiones en vivo. Se usará la actualización periódica.'}));return}
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive'});res.write(': conectado\nretry: 5000\n\n');
  const conn={res};set.add(conn);channels.set(key,set);total++;let ticks=0,closed=false;
  const timer=setInterval(async()=>{try{res.write(': ping\n\n')}catch{}if(++ticks%recheckEvery===0&&!(await recheck().catch(()=>false))){send(res,'revoked');res.end()}},heartbeatMs);
  const close=()=>{if(closed)return;closed=true;clearInterval(timer);set.delete(conn);total--;if(!set.size)channels.delete(key)};req.on('close',close);res.on('close',close);
 }
 return {open,broadcast,get connections(){return total}};
}

// --- Biblioteca de videos e imágenes ---
const MEDIA_ID=/^[a-f0-9-]{36}$/;
function sniffMedia(bytes){if(bytes.length>=12&&bytes.toString('latin1',4,8)==='ftyp')return 'video/mp4';if(bytes.length>=4&&bytes.readUInt32BE(0)===0x1A45DFA3)return 'video/webm';if(bytes.length>=3&&bytes[0]===0xFF&&bytes[1]===0xD8&&bytes[2]===0xFF)return 'image/jpeg';if(bytes.length>=8&&bytes.toString('hex',0,8)==='89504e470d0a1a0a')return 'image/png';return null}
const sendJson=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
async function uploadMedia(req,res,{DB,user,mediaDir}){
 const size=Number(req.headers['content-length']);if(!Number.isSafeInteger(size)||size<=0)return sendJson(res,411,{error:'Falta el tamaño del archivo.'});
 if(size>MEDIA_MAX_FILE)return sendJson(res,413,{error:'El archivo supera '+Math.round(MEDIA_MAX_FILE/1048576)+' MB (límite de subida a través de Cloudflare).'});
 const used=(await DB.prepare('SELECT COALESCE(SUM(size),0) AS n FROM media WHERE user_id=?').bind(user.id).first()).n;if(used+size>MEDIA_QUOTA)return sendJson(res,413,{error:'No hay espacio suficiente en tu biblioteca (500 MB). Borra algún archivo.'});
 let name='Archivo';try{name=decodeURIComponent(String(req.headers['x-file-name']||'Archivo'))}catch{}name=name.replace(/[\u0000-\u001f]/g,'').trim().slice(0,120)||'Archivo';
 const id=crypto.randomUUID(),temp=join(mediaDir,id+'.part'),out=createWriteStream(temp);let received=0,type=null,head=Buffer.alloc(0),failed=null;
 try{for await(const chunk of req){received+=chunk.length;if(received>size||received>MEDIA_MAX_FILE){failed=[413,'El archivo es más grande de lo indicado.'];break}if(!type&&head.length<16){head=Buffer.concat([head,chunk]).subarray(0,16);if(head.length>=12){type=sniffMedia(head);if(!type){failed=[415,'Formato no admitido. Usa MP4, WebM, JPG o PNG.'];break}}}if(!out.write(chunk))await new Promise(r=>out.once('drain',r))}}catch{failed=[400,'La subida se interrumpió.']}
 if(!failed&&!type)type=sniffMedia(head);if(!failed&&!type)failed=[415,'Formato no admitido. Usa MP4, WebM, JPG o PNG.'];if(!failed&&received!==size)failed=[400,'La subida se interrumpió.'];
 await new Promise(r=>out.end(r));
 if(failed){try{unlinkSync(temp)}catch{}req.resume();return sendJson(res,failed[0],{error:failed[1]})}
 renameSync(temp,join(mediaDir,id));await DB.prepare('INSERT INTO media(id,user_id,name,type,size,created) VALUES(?,?,?,?,?,?)').bind(id,user.id,name,type,size,Date.now()).run();
 sendJson(res,201,{ok:true,media:{id,name,type,size,url:'/media/'+id}});
}
async function serveMedia(req,res,{DB,mediaDir,id}){
 const row=MEDIA_ID.test(id)?await DB.prepare('SELECT type FROM media WHERE id=?').bind(id).first():null,file=join(mediaDir,id);
 if(!row||!existsSync(file)){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('No encontrado');return}
 const size=statSync(file).size,headers={'Content-Type':row.type,'Accept-Ranges':'bytes','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'};
 const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
 if(range&&(range[1]||range[2])){let start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2])),end=range[1]&&range[2]?Math.min(Number(range[2]),size-1):size-1;if(start>end||start>=size){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return}res.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':end-start+1});if(req.method==='HEAD'){res.end();return}createReadStream(file,{start,end}).pipe(res);return}
 res.writeHead(200,{...headers,'Content-Length':size});if(req.method==='HEAD'){res.end();return}createReadStream(file).pipe(res);
}

export function createLocalServer({DB,authPath='.runtime/admin-auth.json',mediaDir='.runtime/media',live=createLive({DB}),apk=null}={}){
 let auth=existsSync(authPath)?JSON.parse(readFileSync(authPath,'utf8')):null;mkdirSync(mediaDir,{recursive:true});
 const env=clientIp=>({DB,ADMIN_AUTH:auth,CLIENT_IP:clientIp,MEDIA_REMOVE:id=>{if(MEDIA_ID.test(id))try{unlinkSync(join(mediaDir,id))}catch{}},YTMUSIC_SEARCH:process.env.YTMUSIC_ENABLED==='false'?undefined:searchYouTubeMusic,YOUTUBE_API_KEY:process.env.YOUTUBE_API_KEY,YOUTUBE_API_KEY_SECONDARY:process.env.YOUTUBE_API_KEY_SECONDARY,YOUTUBE_SEARCH_MODE:process.env.YOUTUBE_SEARCH_MODE,QUOTA_WARNING_PERCENT:process.env.QUOTA_WARNING_PERCENT,QUOTA_CRITICAL_PERCENT:process.env.QUOTA_CRITICAL_PERCENT,YOUTUBE_GENERAL_DAILY_LIMIT:process.env.YOUTUBE_GENERAL_DAILY_LIMIT,SEARCH_CACHE_TTL_SECONDS:process.env.SEARCH_CACHE_TTL_SECONDS,REGISTRATION_ENABLED:process.env.REGISTRATION_ENABLED,YOUTUBE_PRIMARY_PROJECT:process.env.YOUTUBE_PRIMARY_PROJECT,YOUTUBE_SECONDARY_PROJECT:process.env.YOUTUBE_SECONDARY_PROJECT,YOUTUBE_PRIMARY_DAILY_LIMIT:process.env.YOUTUBE_PRIMARY_DAILY_LIMIT,YOUTUBE_SECONDARY_DAILY_LIMIT:process.env.YOUTUBE_SECONDARY_DAILY_LIMIT,YOUTUBE_PRIMARY_MINUTE_LIMIT:process.env.YOUTUBE_PRIMARY_MINUTE_LIMIT,YOUTUBE_SECONDARY_MINUTE_LIMIT:process.env.YOUTUBE_SECONDARY_MINUTE_LIMIT});
 return http.createServer(async(req,res)=>{try{
 const remote=(req.socket.remoteAddress||'').replace(/^::ffff:/,'');const loopback=['127.0.0.1','::1'].includes(remote);
 // Detrás del túnel de Cloudflare todo llega desde este mismo equipo: solo entonces se confía en CF-Connecting-IP.
 const cfIp=String(req.headers['cf-connecting-ip']||''),clientIp=loopback&&/^[0-9a-fA-F:.]{3,45}$/.test(cfIp)?cfIp:remote;
 if(!auth&&existsSync(authPath))auth=JSON.parse(readFileSync(authPath,'utf8'));
 const publicOrigin=process.env.PUBLIC_URL?new URL(process.env.PUBLIC_URL).origin:null;
 const setupAllowed=loopback&&!publicOrigin&&!req.headers['x-forwarded-for']&&!req.headers['cf-connecting-ip'];
 const incomingOrigin='http://'+req.headers.host;
 const localHost=['127.0.0.1','localhost','[::1]'].includes(new URL(incomingOrigin).hostname);
 const directLocal=loopback&&localHost&&!req.headers['x-forwarded-for']&&!req.headers['x-forwarded-host']&&!req.headers['cf-connecting-ip']&&(!req.headers.origin||req.headers.origin===incomingOrigin);
 const origin=directLocal?incomingOrigin:(publicOrigin||incomingOrigin),path=req.url.split('?')[0];
 const callWorker=(url,init={})=>worker.fetch(new Request(origin+url,{method:'GET',headers:req.headers,...init}),{...env(clientIp),SETUP_ALLOWED:setupAllowed});
 if(apk?.handleApkRoute&&apk.handleApkRoute(req,res))return;
 // Videos e imágenes: se sirven por partes (Range) para que las TVs puedan repetirlos sin descargarlos enteros.
 const mediaMatch=path.match(/^\/media\/([a-f0-9-]{36})$/);if(mediaMatch&&['GET','HEAD'].includes(req.method))return serveMedia(req,res,{DB,mediaDir,id:mediaMatch[1]});
 if(path==='/api/account/media/upload'&&req.method==='POST'){
  if(req.headers.origin&&req.headers.origin!==origin){req.resume();return sendJson(res,403,{error:'Origen inválido'})}
  const session=await (await callWorker('/api/account/session')).json();if(!session.authenticated){req.resume();return sendJson(res,401,{error:'Inicia sesión con tu cuenta.'})}
  return uploadMedia(req,res,{DB,user:session.user,mediaDir});
 }
 // Conexiones SSE: se validan con la misma ruta de estado que usa cada cliente.
 const roomEvents=path.match(/^\/api\/rooms\/([a-f0-9]{16})\/events$/);
 if((roomEvents||path==='/api/screens/events')&&req.method==='GET'){
  const probePath=roomEvents?'/api/rooms/'+roomEvents[1]:'/api/screens/state',probe=()=>callWorker(probePath);const first=await probe();
  if(!first.ok){res.writeHead(first.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(await first.text());return}
  const key=roomEvents?'room:'+roomEvents[1]:'screen:'+(await first.json()).id;return live.open(req,res,key,async()=>(await probe()).ok);
 }
 const chunks=[];let length=0;for await(const c of req){length+=c.length;if(length>65536){res.writeHead(413);res.end();return}chunks.push(c)}
 const body=Buffer.concat(chunks);
 if(req.url==='/api/network'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});const detected=inviteOrigin(req.socket.localAddress);const networkOrigin=detected?new URL(detected):null;if(networkOrigin)networkOrigin.port=String(req.socket.localPort);res.end(JSON.stringify({origin:publicOrigin||networkOrigin?.origin||null}));return}
 if(req.url==='/api/admin/setup'&&req.method==='POST'){
  if(!setupAllowed){res.writeHead(403);res.end(JSON.stringify({error:'Configura la clave desde http://127.0.0.1:3217/admin en la PC.'}));return}
  if(req.headers.origin&&req.headers.origin!==origin){res.writeHead(403);res.end('{}');return}
  if(auth){res.writeHead(409);res.end(JSON.stringify({error:'La clave ya está configurada.'}));return}
  const b=JSON.parse(body);if(typeof b.password!=='string'||b.password.length<10||b.password.length>200){res.writeHead(400);res.end(JSON.stringify({error:'Usa una clave de 10 a 200 caracteres.'}));return}
  const record=await passwordRecord(b.password);if(auth){res.writeHead(409);res.end('{}');return}
  writeFileSync(authPath,JSON.stringify(record),{flag:'wx'});auth=record;res.writeHead(201,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true}));return;
 }
 const r=await callWorker(req.url,{method:req.method,...(!['GET','HEAD'].includes(req.method)?{body}:{})});
 const headers=Object.fromEntries(r.headers),notify=headers['x-spoticola-notify'];delete headers['x-spoticola-notify'];
 res.writeHead(r.status,headers);
 if((req.url==='/'||req.url.startsWith('/?')||req.url==='/admin'||req.url==='/app'||req.url.startsWith('/app?')||req.url==='/player'||req.url.startsWith('/player?'))&&r.status===200){const html=await r.text();const detected=inviteOrigin(req.socket.localAddress);const n=detected?new URL(detected):null;if(n)n.port=String(req.socket.localPort);const inviteBase=publicOrigin||n?.origin;res.end(inviteBase?html.replace('<head>','<head><meta name="invite-origin" content="'+inviteBase+'">'):html)}else{res.end(Buffer.from(await r.arrayBuffer()))}
 if(notify)live.broadcast(notify.split(',')).catch(()=>{});
 }catch(e){console.error('SpotiCola:',e);if(!res.headersSent){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'No se pudo completar la solicitud.'}))}else res.end()}});
}
if(process.argv[1]?.endsWith('local.mjs')){try{process.loadEnvFile('.env')}catch(e){if(e.code!=='ENOENT')throw e}mkdirSync('.runtime',{recursive:true});const DB=database('.runtime/spoticola.sqlite');const port=Number(process.env.PORT)||3217;let apk=null;try{apk=await import('./apk.mjs');apk.startDiscovery?.({httpPort:port,publicUrl:process.env.PUBLIC_URL||''})}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')console.error('SpotiCola: no se pudo iniciar el soporte de la app Android',e)}createLocalServer({DB,apk}).listen(port,'0.0.0.0',()=>console.log('SpotiCola: '+(process.env.PUBLIC_URL||'http://127.0.0.1:'+port)+'/app'))}
