const assets=/* ASSETS */ {};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function handle(request,env,now=Date.now()){
 const u=new URL(request.url),p=u.pathname;
 try{
 if(!p.startsWith('/api/')){const key=p==='/'?'/index.html':p;const body=assets[key];if(!body)return new Response('No encontrado',{status:404});const ext=key.split('.').pop();return new Response(ext==='png'?Uint8Array.from(atob(body),c=>c.charCodeAt(0)):body,{headers:{'Content-Type':({html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png'})[ext]||'text/plain','Cache-Control':key==='/sw.js'?'no-cache':'public, max-age=60','Referrer-Policy':'strict-origin-when-cross-origin'}});}
 if(request.method==='POST'&&request.headers.get('Origin')&&request.headers.get('Origin')!==u.origin)return json({error:'Origen inválido'},403);
 const db=env.DB;
 if(p==='/api/rooms'&&request.method==='POST'){
 const b=await request.json();const name=String(b.name||'').trim().slice(0,60);if(!name)return json({error:'Escribe tu nombre'},400);
 const id=crypto.randomUUID().replaceAll('-','').slice(0,16),owner=crypto.randomUUID(),expires=now+86400000;
 await db.prepare('INSERT INTO rooms(id,owner,name,expires) VALUES(?,?,?,?)').bind(id,owner,name,expires).run();return json({id,owner,expires},201);
 }
 const match=p.match(/^\/api\/rooms\/([a-f0-9]{16})(?:\/(songs|control|next))?$/);if(!match)return json({error:'Ruta inválida'},404);
 const [,id,action]=match;const room=await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();if(!room)return json({error:'La sala no existe'},404);if(now>=room.expires)return json({error:'La sesión de 24 horas ha vencido'},410);
 const host=request.headers.get('Authorization')===`Bearer ${room.owner}`;
 if(request.method==='GET'&&!action){const q=await db.prepare('SELECT * FROM songs WHERE room=? ORDER BY created,id').bind(id).all();return json({id,name:room.name,expires:room.expires,now,current:room.current?JSON.parse(room.current):null,playing:!!room.playing,volume:room.volume,queue:q.results});}
 if(request.method!=='POST')return json({error:'Método inválido'},405);
 const b=await request.json();
 if(action==='songs'){
 if(!/^[\w-]{11}$/.test(b.video||''))return json({error:'Enlace de YouTube inválido'},400);
 const count=await db.prepare('SELECT COUNT(*) AS n FROM songs WHERE room=?').bind(id).first();if(count.n>=100)return json({error:'La cola está llena (100 canciones)'},429);
 const song={id:crypto.randomUUID(),video:b.video,title:String(b.title||'Video de YouTube').slice(0,150)};
 await db.prepare('INSERT INTO songs(id,room,video,title,created) VALUES(?,?,?,?,?)').bind(song.id,id,song.video,song.title,now).run();return json({ok:true},201);
 }
 if(action==='next'){
 if(!host)return json({error:'Solo el anfitrión cambia de canción'},403);
 // Claim the next item atomically, even if two player events arrive together.
 const song=await db.prepare('DELETE FROM songs WHERE id=(SELECT id FROM songs WHERE room=? ORDER BY created,id LIMIT 1) RETURNING *').bind(id).first();
 await db.prepare('UPDATE rooms SET current=?,playing=? WHERE id=?').bind(song?JSON.stringify(song):null,song?1:0,id).run();return json({ok:true});
 }
 if(action==='control'){
 if(!host)return json({error:'Solo el anfitrión controla la reproducción'},403);
 if(typeof b.playing==='boolean')await db.prepare('UPDATE rooms SET playing=? WHERE id=?').bind(b.playing?1:0,id).run();
 if(Number.isFinite(b.volume))await db.prepare('UPDATE rooms SET volume=? WHERE id=?').bind(Math.max(0,Math.min(100,Math.round(b.volume))),id).run();return json({ok:true});
 }
 return json({error:'Ruta inválida'},404);
 }catch(e){return json({error:'No se pudo completar la solicitud. Intenta de nuevo.'},500);}
}
export default {fetch(request,env){return handle(request,env)}};
