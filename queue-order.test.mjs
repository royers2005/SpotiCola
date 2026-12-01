import {test} from 'node:test';import assert from 'node:assert/strict';import {handle,passwordRecord} from './worker.js';import {database} from './local.mjs';
async function fixture(){const DB=database();let now=Date.now();const env={DB,ADMIN_AUTH:await passwordRecord('Queue-admin-2026!'),CLIENT_IP:crypto.randomUUID(),YTMUSIC_SEARCH:async()=>({items:Array.from({length:10},(_,i)=>({video:String(i+1).padStart(11,'0'),title:'Auto '+(i+1),channel:'Artista'})),hasMore:false})};
 const call=async(path,body,cookie='')=>{const r=await handle(new Request('https://app.test/api/'+path,{method:body?'POST':'GET',headers:{Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})}),env,now);return {status:r.status,data:await r.json(),cookie:r.headers.get('Set-Cookie')?.split(';')[0]}};
 const a=await call('account/register',{username:'colaorden',password:'Queue-user-2026!'}),room=(await call('rooms',{name:'Cola'},a.cookie)).data.id;
 return {call,cookie:a.cookie,room,advance:n=>now+=n}}
test('las canciones pedidas suenan antes que la lista automática pendiente',async()=>{const f=await fixture(),r='rooms/'+f.room;
 f.advance(5000);await f.call(r+'/search?q=algo',undefined,f.cookie);
 await f.call(r+'/songs',{video:'aaaaaaaaaaa',title:'Primera'},f.cookie);await f.call(r+'/next',{},f.cookie);
 f.advance(1000);await f.call(r+'/next',{},f.cookie);
 let d=(await f.call(r,undefined,f.cookie)).data;assert.equal(d.current.fallback,1);const pending=d.queue.filter(s=>s.fallback&&s.created>d.current.created).length;assert.ok(pending>0);
 f.advance(60000);await f.call(r+'/songs',{video:'bbbbbbbbbbb',title:'Pedido 1'},f.cookie);f.advance(1000);await f.call(r+'/songs',{video:'ccccccccccc',title:'Pedido 2'},f.cookie);
 const played=[];for(let i=0;i<pending+2;i++){f.advance(1000);await f.call(r+'/next',{},f.cookie);played.push((await f.call(r,undefined,f.cookie)).data.current.title)}
 assert.deepEqual(played.slice(0,2),['Pedido 1','Pedido 2']);assert.ok(played.slice(2).every(t=>t.startsWith('Auto ')));assert.equal(new Set(played).size,played.length);
});
test('sin lista automática pendiente, los pedidos se agregan al final en orden',async()=>{const f=await fixture(),r='rooms/'+f.room;
 for(const [v,t] of [['aaaaaaaaaaa','Uno'],['bbbbbbbbbbb','Dos'],['ccccccccccc','Tres']])await f.call(r+'/songs',{video:v,title:t},f.cookie);
 const d=(await f.call(r,undefined,f.cookie)).data;assert.deepEqual(d.queue.map(s=>s.title),['Uno','Dos','Tres']);
});
test('arrastrar reordena la lista y "siguiente" respeta el nuevo orden',async()=>{const f=await fixture(),r='rooms/'+f.room;
 for(const [video,title] of [['aaaaaaaaaaa','A'],['bbbbbbbbbbb','B'],['ccccccccccc','C'],['ddddddddddd','D']]){f.advance(10);await f.call(r+'/songs',{video,title},f.cookie)}
 const titles=async()=>(await f.call(r,undefined,f.cookie)).data.queue.map(s=>s.title);const id=async t=>(await f.call(r,undefined,f.cookie)).data.queue.find(s=>s.title===t).id;
 await f.call(r+'/next',{},f.cookie);assert.equal((await f.call(r,undefined,f.cookie)).data.current.title,'A');
 assert.equal((await f.call(r+'/move-song',{songId:await id('D'),beforeId:await id('B')},f.cookie)).status,200);assert.deepEqual(await titles(),['A','D','B','C']);
 assert.equal((await f.call(r+'/move-song',{songId:await id('A'),beforeId:null},f.cookie)).status,200);assert.deepEqual(await titles(),['D','B','C','A']);
 const d=(await f.call(r,undefined,f.cookie)).data;assert.equal(d.current.title,'A');assert.equal(d.current.created,d.queue.at(-1).created,'la canción actual conserva su posición nueva');
 assert.equal((await f.call(r+'/move-song',{songId:await id('B'),beforeId:null},f.cookie)).status,200);assert.deepEqual(await titles(),['D','C','A','B']);
 await f.call(r+'/next',{},f.cookie);assert.equal((await f.call(r,undefined,f.cookie)).data.current.title,'B','siguiente respeta el nuevo orden');
 f.advance(10);await f.call(r+'/songs',{video:'eeeeeeeeeee',title:'E'},f.cookie);assert.equal((await titles()).at(-1),'E','las nuevas van al final');
 assert.equal((await f.call(r+'/move-song',{songId:crypto.randomUUID(),beforeId:null},f.cookie)).status,409);assert.equal((await f.call(r+'/move-song',{songId:'x'},f.cookie)).status,400);
});
