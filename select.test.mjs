import {test} from 'node:test';import assert from 'node:assert/strict';import {database} from './local.mjs';import {handle,passwordRecord} from './worker.js';
test('un móvil selecciona una canción, pasa a Ahora suena y conserva el orden restante',async()=>{
 const DB=database(),ADMIN_AUTH=await passwordRecord('Select-queue-test-2026!'),now=Date.UTC(2026,10,15,12);let cookie='';
 const call=async(path,body,{admin=false,token=''}={})=>{const r=await handle(new Request('https://app.test/api/'+path,{method:body?'POST':'GET',headers:{...(admin?{Cookie:cookie}:{}),...(token?{'X-Device-Token':token}:{})},...(body?{body:JSON.stringify(body)}:{})}),{DB,ADMIN_AUTH},now);return {status:r.status,data:await r.json(),cookie:r.headers.get('Set-Cookie')}};
 const login=await call('account/register',{username:'selectclient',password:'Select-queue-test-2026!'});cookie=login.cookie.split(';')[0];const room=(await call('rooms',{name:'Lista'},{admin:true})).data;const path='rooms/'+room.id,token=crypto.randomUUID();await call(path+'/permissions',{guest:{select:true,skip:true,remove:true}},{admin:true});await call(path+'/join',{invite:room.invite.token},{token});
 for(const title of ['Primera','Segunda','Tercera'])await call(path+'/songs',{title,video:'M7lc1UVf-VE'},{token});
 const initial=(await call(path,undefined,{token})).data;const target=initial.queue[1];assert.equal((await call(path+'/select',{songId:target.id})).status,401);
 assert.equal((await call(path+'/select',{songId:target.id},{token})).status,200);
 const updated=(await call(path,undefined,{admin:true})).data;assert.equal(updated.current.id,target.id);assert.equal(updated.current.title,target.title);assert.equal(updated.playing,true);assert.deepEqual(updated.queue.map(s=>s.id),initial.queue.map(s=>s.id));
 assert.equal((await call(path+'/select',{songId:target.id},{token})).status,200);
 assert.equal((await call(path+'/select',{songId:'incorrecto'},{token})).status,400);
 const other=(await call('rooms',{name:'Otra sala'},{admin:true})).data;assert.equal((await call('rooms/'+other.id+'/select',{songId:initial.queue[0].id},{admin:true})).status,409);assert.equal((await call(path,undefined,{token})).data.queue.length,3);
 await call(path+'/next',{},{token});assert.equal((await call(path,undefined,{token})).data.current.title,initial.queue[2].title);
 await call(path+'/next',{},{token});const ended=(await call(path,undefined,{token})).data;assert.equal(ended.playing,false);assert.equal(ended.queue.length,3);
 assert.equal((await call(path+'/remove-song',{songId:target.id})).status,401);assert.equal((await call('rooms/'+other.id+'/remove-song',{songId:target.id},{admin:true})).status,409);
 assert.equal((await call(path+'/remove-song',{songId:target.id},{token})).status,200);assert.equal((await call(path,undefined,{token})).data.queue.length,2);
 await call(path+'/select',{songId:initial.queue[0].id},{token});await call(path+'/remove-song',{songId:initial.queue[0].id},{token});const next=(await call(path,undefined,{token})).data;assert.equal(next.current.id,initial.queue[2].id);assert.equal(next.playing,true);
 await call(path+'/remove-song',{songId:initial.queue[2].id},{token});const empty=(await call(path,undefined,{token})).data;assert.equal(empty.current,null);assert.equal(empty.playing,false);assert.equal(empty.queue.length,0);
});
