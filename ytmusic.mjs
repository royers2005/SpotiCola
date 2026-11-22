import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('./ytmusic-search.py',import.meta.url));
let running=0;
export function searchYouTubeMusic(query,{page=1}={}){return new Promise((resolve,reject)=>{
 if(running>=2)return reject(Error('YTMUSIC_BUSY'));
 const local=fileURLToPath(new URL(process.platform==='win32'?'./.runtime/ytmusic-venv/Scripts/python.exe':'./.runtime/ytmusic-venv/bin/python',import.meta.url));
 const python=process.env.YTMUSIC_PYTHON||(existsSync(local)?local:(process.platform==='win32'?'python':'python3'));
 running++;let done=false,output='';const child=spawn(python,['-I',script],{windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
 const finish=(err,result)=>{if(done)return;done=true;clearTimeout(timer);running--;err?reject(err):resolve(result)};
 const timer=setTimeout(()=>{child.kill();finish(Error('YTMUSIC_TIMEOUT'))},12000);
 child.on('error',()=>finish(Error('YTMUSIC_UNAVAILABLE')));child.stdin.on('error',()=>{});child.stderr.on('data',()=>{});
 child.stdout.on('data',chunk=>{output+=chunk;if(output.length>65536){child.kill();finish(Error('YTMUSIC_RESPONSE_TOO_LARGE'))}});
 child.on('close',code=>{if(done)return;try{const result=JSON.parse(output);if(code!==0||!Array.isArray(result.items))throw Error();finish(null,result)}catch{finish(Error('YTMUSIC_UNAVAILABLE'))}});
 child.stdin.end(JSON.stringify({query,page}));
})}
