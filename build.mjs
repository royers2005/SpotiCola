import {mkdirSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {buildSync} from 'esbuild';
mkdirSync('dist/server',{recursive:true});
const assets={};for(const f of ['index.html','app.js','style.css','sw.js','manifest.webmanifest','icon.svg','tv.html','tv.js'])assets['/'+f]=readFileSync('public/'+f,'utf8');
assets['/qr.js']=buildSync({stdin:{contents:"import QRCode from 'qrcode'; window.QRCode=QRCode;",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',minify:true}).outputFiles[0].text;
for(const size of [192,512])assets['/icon-'+size+'.png']=readFileSync('public/icon-'+size+'.png').toString('base64');
writeFileSync('dist/server/index.js',readFileSync('worker.js','utf8').replace('/* ASSETS */ {}',JSON.stringify(assets)));
mkdirSync('dist/.openai',{recursive:true});cpSync('.openai/hosting.json','dist/.openai/hosting.json');cpSync('drizzle','dist/.openai/drizzle',{recursive:true});
