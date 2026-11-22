// SpotiCola TV: muestra la música de su sala (sincronizada con el reloj del servidor) o un video/imagen guardado.
const $=id=>document.getElementById(id),TOKEN=/^[A-Za-z0-9-]{16,64}$/;
function newToken(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)}
const params=new URLSearchParams(location.search);let token=params.get('device')||'';
try{if(TOKEN.test(token))localStorage.setItem('spoticola-screen',token);else token=localStorage.getItem('spoticola-screen')||''}catch{}
if(!TOKEN.test(token)){token=newToken();try{localStorage.setItem('spoticola-screen',token)}catch{}}
const model=(params.get('model')||navigator.userAgent).slice(0,80);
const headers=()=>({'Content-Type':'application/json','X-Screen-Token':token});
let state=null,clockOffset=0,bestRtt=Infinity,bestAt=0,player=null,ready=false,loadedId='',loadedVideo='',endedSent='',lastSeek=0,mediaKey='',infoTimer=0,lastFetch=0,refreshing=false,pending=false;

async function post(path,body={}){const r=await fetch(path,{method:'POST',headers:headers(),body:JSON.stringify(body)});return r.json().catch(()=>({}))}
function notice(text,ms=8000){$('notice').textContent=text;$('notice').hidden=!text;clearTimeout(notice.t);if(text&&ms)notice.t=setTimeout(()=>$('notice').hidden=true,ms)}
function show(id){for(const layer of ['pair','idle','player-wrap','media'])$(layer).hidden=layer!==id}

// Reloj del servidor: se queda con la medición de menor latencia para estimar la diferencia.
async function refresh(){if(refreshing){pending=true;return}refreshing=true;try{
 const t0=Date.now();const r=await fetch('/api/screens/state',{headers:headers(),cache:'no-store'});const t1=Date.now();
 if(r.status===401||r.status===400){await post('/api/screens/hello',{model});return}
 if(!r.ok)throw Error();const data=await r.json();lastFetch=Date.now();const rtt=t1-t0;if(rtt<=bestRtt*1.5||Date.now()-bestAt>60000){bestRtt=rtt;bestAt=Date.now();clockOffset=data.now-(t0+t1)/2}
 state=data;render();
}catch{notice('Sin conexión con el servidor. Reintentando…',0)}finally{refreshing=false;if(pending){pending=false;refresh()}}}
function serverNow(){return Date.now()+clockOffset}
function targetSeconds(){const r=state?.room;if(!r?.current)return 0;return r.playing?Math.max(0,(serverNow()-r.startedAt)/1000):(r.pausedPos||0)/1000}

function render(){if(!state)return;if($('notice').textContent.startsWith('Sin conexión'))notice('');
 if(!state.paired){stopPlayer();stopMedia();$('code').textContent=state.code?state.code.slice(0,3)+'-'+state.code.slice(3):'······';$('pair-model').textContent=model;show('pair');return}
 if(state.role==='kiosk'){location.replace('/totem/?device='+encodeURIComponent(token));return}
 if(state.source==='media'&&state.media){stopPlayer();showMedia(state.media);return}
 stopMedia();const room=state.room;
 if(!room){stopPlayer();idle('PANTALLA VINCULADA',state.name||'Pantalla lista','Asígnala a una sala desde el panel: Configurar → Televisores y tótems.');return}
 if(!room.current){stopPlayer();idle(room.name.toUpperCase(),'Esperando música','Agrega canciones desde el celular o el tótem.');return}
 show('player-wrap');ensurePlayer();applyPlayback();
}
function idle(eyebrow,title,text){$('idle-eyebrow').textContent=eyebrow;$('idle-title').textContent=title;$('idle-text').textContent=text;show('idle');$('info').classList.add('hide')}

function showMedia(media){const key=media.id+':'+state.muted;show('media');$('info').classList.add('hide');if(mediaKey===key)return;mediaKey=key;
 const el=document.createElement(media.type.startsWith('video/')?'video':'img');el.src=media.url;
 if(el.tagName==='VIDEO'){el.loop=true;el.autoplay=true;el.playsInline=true;el.muted=state.muted;el.play().catch(()=>{el.muted=true;el.play().catch(()=>{});if(!state.muted)askUnmute(()=>{el.muted=false})})}else el.alt=media.name;
 $('media').replaceChildren(el)}
function stopMedia(){if(!mediaKey)return;mediaKey='';$('media').replaceChildren()}

function ensurePlayer(){if(player||ensurePlayer.loading)return;ensurePlayer.loading=true;
 window.onYouTubeIframeAPIReady=()=>{player=new YT.Player('player',{width:'100%',height:'100%',playerVars:{autoplay:0,controls:0,disablekb:1,fs:0,iv_load_policy:3,playsinline:1,rel:0,mute:1,origin:location.origin,widget_referrer:location.href},events:{onReady:()=>{ready=true;applyPlayback()},onStateChange:onState,onError:onError,onAutoplayBlocked:()=>{player.mute();if(!state?.muted)askUnmute(()=>player.unMute())}}})};
 const s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';s.onerror=()=>{ensurePlayer.loading=false;notice('No se pudo cargar YouTube. Revisa la conexión a internet.',0)};document.head.append(s)}
function stopPlayer(){if(player&&ready&&loadedId){try{player.stopVideo()}catch{}}loadedId='';loadedVideo=''}
function applyPlayback(){const room=state?.room,cur=room?.current;if(!player||!ready||!cur||state.source==='media')return;
 if(state.muted)player.mute();else player.unMute();player.setVolume(room.volume);
 if(loadedId!==cur.id){const sameVideo=loadedVideo===cur.video;loadedId=cur.id;loadedVideo=cur.video;endedSent='';lastSeek=Date.now();const startSeconds=targetSeconds();
  if(sameVideo)player.seekTo(startSeconds,true);else if(room.playing)player.loadVideoById({videoId:cur.video,startSeconds});else player.cueVideoById({videoId:cur.video,startSeconds});
  showInfo();return}
 const ps=player.getPlayerState();
 if(room.playing){if(ps===2||ps===5||ps===-1||ps===0&&endedSent!==cur.id)player.playVideo();
  if(ps===1&&Date.now()-lastSeek>4000){const drift=player.getCurrentTime()-targetSeconds();if(Math.abs(drift)>1.2){player.seekTo(targetSeconds()+.25,true);lastSeek=Date.now()}}}
 else if(ps===1||ps===3)player.pauseVideo();
}
function onState(e){if(e.data===0&&loadedId&&endedSent!==loadedId){endedSent=loadedId;post('/api/screens/ended',{songId:loadedId}).then(refresh,refresh)}if(e.data===1)notice('')}
function onError(e){const code=String(e.data),songId=loadedId;post('/api/screens/error',{songId,code}).then(refresh,refresh);
 notice(['100','101','150'].includes(code)?'Este video no se puede reproducir aquí; pasando al siguiente.':'YouTube no pudo reproducir en esta pantalla (error '+code+').',10000)}
function showInfo(){const room=state.room;$('info-room').textContent=room.name;$('info-title').textContent=room.current.title;$('info-next').textContent=room.next?'Sigue: '+room.next:'';$('info').classList.remove('hide');clearTimeout(infoTimer);infoTimer=setTimeout(()=>$('info').classList.add('hide'),9000)}
function askUnmute(action){notice('Toca la pantalla o pulsa OK para activar el sonido.',0);$('unmute').hidden=false;$('unmute').onclick=()=>{action();$('unmute').hidden=true;notice('')}}

// Avisos en vivo (SSE) leídos con fetch para poder enviar el token en una cabecera.
function liveEvents(url,onEvent){let connected=false,retry=1000;(async()=>{for(;;){try{const r=await fetch(url,{headers:headers(),cache:'no-store'});if(!r.ok||!r.body)throw Error(String(r.status));connected=true;retry=1000;onEvent('open');const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();let buf='';for(;;){const {value,done}=await reader.read();if(done)break;buf+=value;let i;while((i=buf.indexOf('\n\n'))>=0){const line=buf.slice(0,i).split('\n').find(l=>l.startsWith('event:'));buf=buf.slice(i+2);if(line)onEvent(line.slice(6).trim())}}}catch{}connected=false;await new Promise(r=>setTimeout(r,retry));retry=Math.min(30000,retry*2)}})();return {get connected(){return connected}}}
const live=liveEvents('/api/screens/events',()=>refresh());

(async()=>{await post('/api/screens/hello',{model}).catch(()=>{});await refresh();
 setInterval(()=>{if(Date.now()-lastFetch>(live.connected?30000:3000))refresh()},1000);
 setInterval(applyPlayback,1000);
 try{const lock=async()=>{if(document.visibilityState==='visible')await navigator.wakeLock?.request('screen')};document.addEventListener('visibilitychange',()=>lock().catch(()=>{}));await lock()}catch{}
})();
