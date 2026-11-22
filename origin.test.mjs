import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';import {database,createLocalServer} from './local.mjs';import {passwordRecord} from './worker.js';
test('proxy HTTPS y acceso local aceptan solo su origen correcto',async()=>{
 const previous=process.env.PUBLIC_URL;process.env.PUBLIC_URL='https://spoticola.haciendaerp.com';const directory=mkdtempSync(join(tmpdir(),'spoticola-origin-')),authPath=join(directory,'auth.json');writeFileSync(authPath,JSON.stringify(await passwordRecord('Origin-test-password-2026!')));const server=createLocalServer({DB:database(),authPath});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 try{
  const login=(origin,host)=>fetch(base+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...(host?{Host:host}:{})},body:JSON.stringify({password:'Origin-test-password-2026!'})});
  const publicLogin=await login('https://spoticola.haciendaerp.com','spoticola.haciendaerp.com');assert.equal(publicLogin.status,200);assert.match(publicLogin.headers.get('Set-Cookie'),/Secure/);
  const localLogin=await login(base);assert.equal(localLogin.status,200);assert.ok(!localLogin.headers.get('Set-Cookie').includes('Secure'));
  const forged=await login('https://dominio-ajeno.example','spoticola.haciendaerp.com');assert.equal(forged.status,403);assert.equal((await forged.json()).error,'Origen inválido');
  const network=await (await fetch(base+'/api/network')).json();assert.equal(network.origin,'https://spoticola.haciendaerp.com');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));if(previous===undefined)delete process.env.PUBLIC_URL;else process.env.PUBLIC_URL=previous;unlinkSync(authPath);rmdirSync(directory)}
});
