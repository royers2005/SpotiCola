// Cambia la contraseña de una cuenta desde la terminal del servidor.
// Uso: node reset-password.mjs <usuario>
import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {passwordRecord} from './dist/server/index.js';

const file=process.env.DB_FILE||'.runtime/spoticola.sqlite';
const username=String(process.argv[2]||'').trim().toLowerCase().replace(/^@/,'');
if(!username){console.error('Uso: node reset-password.mjs <usuario>');process.exit(1)}
if(!existsSync(file)){console.error('No existe la base de datos '+file);process.exit(1)}
const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
const user=db.prepare('SELECT id,username FROM users WHERE lower(username)=?').get(username);
if(!user){console.error('No existe la cuenta "'+username+'".');process.exit(1)}
if(!process.stdin.isTTY){console.error('Ejecuta este comando en una terminal interactiva.');process.exit(1)}

let muted=false;const output=new Writable({write(chunk,encoding,next){if(!muted)process.stdout.write(chunk);next()}});output.isTTY=true;
const rl=createInterface({input:process.stdin,output,terminal:true});
const ask=prompt=>new Promise(resolve=>{process.stdout.write(prompt);muted=true;rl.question('',value=>{muted=false;process.stdout.write('\n');resolve(value)})});
try{
 const a=await ask('Nueva contraseña para '+user.username+' (mínimo 10 caracteres): '),b=await ask('Repítela: ');
 if(a.length<10||a.length>200)throw Error('La contraseña debe tener entre 10 y 200 caracteres.');
 if(a!==b)throw Error('Las contraseñas no coinciden.');
 const record=await passwordRecord(a);
 db.prepare('UPDATE users SET salt=?,password_hash=? WHERE id=?').run(record.salt,record.hash,user.id);
 const closed=db.prepare('DELETE FROM user_sessions WHERE user_id=?').run(user.id).changes;
 console.log('Contraseña cambiada para '+user.username+'. Sesiones cerradas: '+closed+'.');
}catch(e){console.error(e.message);process.exitCode=1}finally{rl.close();db.close()}
