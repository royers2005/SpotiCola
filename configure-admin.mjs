import {mkdirSync,existsSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';
import {passwordRecord} from './dist/server/index.js';
mkdirSync('.runtime',{recursive:true});const file='.runtime/admin-auth.json';
if(existsSync(file)){console.log('El administrador ya tiene clave. No se modificó.');process.exit(0)}
if(!process.stdin.isTTY){console.error('Ejecuta este comando en una terminal interactiva.');process.exit(1)}
let muted=false;const output=new Writable({write(chunk,encoding,next){if(!muted)process.stdout.write(chunk);next()}});output.isTTY=true;
const rl=createInterface({input:process.stdin,output,terminal:true});
const ask=prompt=>new Promise(resolve=>{process.stdout.write(prompt);muted=true;rl.question('',value=>{muted=false;process.stdout.write('\n');resolve(value)})});
try{const a=await ask('Clave del administrador (mínimo 10 caracteres): '),b=await ask('Repite la clave: ');if(a.length<10||a.length>200||a!==b)throw Error('Las claves no coinciden o su longitud es inválida.');writeFileSync(file,JSON.stringify(await passwordRecord(a)),{flag:'wx'});console.log('Administrador configurado. Accede a /admin.')}catch(e){console.error(e.message);process.exitCode=1}finally{rl.close()}
