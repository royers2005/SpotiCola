import {networkInterfaces} from 'node:os';
export function inviteOrigin(localAddress, interfaces=networkInterfaces()) {
 const address=(localAddress||'').replace(/^::ffff:/,'');
 const usable=ip=>/^\d+\.\d+\.\d+\.\d+$/.test(ip)&&!ip.startsWith('127.')&&!ip.startsWith('169.254.');
 if(usable(address))return `http://${address}:3217`;
 const candidates=Object.entries(interfaces).flatMap(([name,list])=>list.filter(i=>!i.internal&&i.family==='IPv4'&&usable(i.address)).map(i=>({name,ip:i.address})));
 candidates.sort((a,b)=>score(b)-score(a));
 function score(i){return (/wi-?fi|ethernet|wlan/i.test(i.name)?10:0)-(/virtual|vethernet|vmware|vpn|docker|wsl|bluetooth|tailscale|zerotier/i.test(i.name)?30:0)}
 return candidates[0]?`http://${candidates[0].ip}:3217`:null;
}
