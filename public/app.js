const $=id=>document.getElementById(id);const adminMode=location.pathname==='/admin',accountMode=location.pathname==='/app',totemMode=location.pathname.startsWith('/totem');let playerMode=location.pathname==='/player';let roomId=new URLSearchParams(location.search).get('room'),host=false,state,player,ready=false,activated=false,loaded='',busy=false,offset=0,installEvent;
let inviteBase=location.origin;
let shownInvite=null;
function inviteLink(){return inviteBase+'/?room='+roomId+'&invite='+state.invite.token}
function formatRemaining(ms){const h=Math.floor(ms/3600000);return h>=48?Math.floor(h/24)+' días':[h,Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')}
async function prepareInvite(){
 const invite=state?.invite;shownInvite=invite?.token||'';const message=$('qr-message'),canvas=$('qr');
 $('invite-state').textContent=invite?.active?'QR activo hasta el '+new Date(invite.expires).toLocaleString('es')+'.':'No hay una invitación activa. Crea un QR nuevo para que tu gente pueda unirse.';
 $('invite-cancel').hidden=!invite?.active;$('copy').hidden=!invite?.active;canvas.hidden=!invite?.active;
 if(!invite?.active){message.textContent='';$('qr-retry').hidden=true;return}
 const hint=document.querySelector('meta[name="invite-origin"]')?.content;
 const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname);
 message.textContent='Preparando código QR…';
 try{
  if(local){if(hint){inviteBase=hint}else{const r=await fetch('/api/network',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error();const n=await r.json();if(!n.origin)throw Error();inviteBase=n.origin}}
  if(!window.QRCode?.toCanvas)throw Error();
  await QRCode.toCanvas(canvas,inviteLink(),{width:184,margin:2,color:{dark:'#111510',light:'#ffffff'}});
  message.textContent=inviteBase; $('qr-retry').hidden=true;
 }catch{message.textContent='No se pudo generar el QR. Comprueba la conexión de la PC y pulsa Reintentar.';$('qr-retry').hidden=false}
}
$('invite-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{await api('/invite',{durationMinutes:Number($('invite-duration').value)});await sync();await prepareInvite();toast('QR nuevo listo. El anterior ya no funciona.')}catch(err){toast(err.message)}finally{e.submitter.disabled=false}};
$('invite-cancel').onclick=async()=>{if(!confirm('¿Cancelar la invitación? Los teléfonos conectados saldrán de la sala. Los tótems siguen funcionando.'))return;try{await api('/invite-cancel',{});await sync();await prepareInvite();toast('Invitación cancelada.')}catch(e){toast(e.message)}};
function toast(t){$('toast').textContent=t;$('toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.display='none',5000)}
async function api(path='',body){const r=await fetch('/api/rooms'+(roomId?'/'+roomId:'')+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...deviceHeaders(),...(playerToken?{'X-Player-Token':playerToken}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok){if(r.status===410||r.status===404)expire(d.code);if(d.code==='JOIN_REQUIRED')joined=false;if(d.code==='SCREEN_UNASSIGNED'&&totemMode)location.reload();if(r.status===401&&manager){player?.stopVideo?.();location.reload()}const error=Error(d.error);error.code=d.code;throw error}return d}
function expire(code){if(manager&&currentAccount){localStorage.removeItem('spoticola-room-'+currentAccount.id)}if(player?.stopVideo)player.stopVideo();const invite=code==='INVITE_ENDED';$('expired-title').innerHTML=invite?'Esta invitación<br>ha terminado.':'Esta sala<br>ya no está activa.';$('expired-text').textContent=invite?'Pide al anfitrión que te muestre el QR nuevo.':'El anfitrión cerró esta sala.';$('new-room').hidden=!manager;$('room').hidden=true;$('welcome').hidden=true;$('expired').hidden=false;state=null;clearInterval(poll);live?.stop()}
$('create').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{roomId=null;const room=await api('',{name:$('name').value,...roomSchedulePayload()});localStorage.setItem('spoticola-room-'+currentAccount.id,room.id);location.href='/player?room='+room.id}catch(e){toast(e.message);e.submitter.disabled=false}};
function parseVideo(value){try{const u=new URL(value);if(['youtu.be','www.youtu.be'].includes(u.hostname))return u.pathname.slice(1);if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(u.hostname))return u.searchParams.get('v')||u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1]}catch{}return null}
$('add').onsubmit=async e=>{e.preventDefault();const video=parseVideo($('link').value);if(!/^[\w-]{11}$/.test(video||''))return toast('Pega un enlace válido de un video de YouTube.');e.submitter.disabled=true;try{await api('/songs',{video,title:$('songtitle').value.trim()||'Video de YouTube · '+video});$('add').reset();toast('Tu canción ya está en la cola');await sync()}catch(e){toast(e.message)}finally{e.submitter.disabled=false}};
// fromSongId evita saltos dobles: si otra pantalla o teléfono ya avanzó, el servidor no vuelve a saltar.
async function advance(){if(busy)return;busy=true;try{await api('/next',{fromSongId:state?.current?.id});await sync()}catch(e){toast(e.message)}finally{busy=false}}
const can=permission=>!!state?.permissions?.[permission];
$('next').onclick=advance;
$('play').onclick=async()=>{if(!state)return;try{if(!state.current){if(state.queue.length)await advance();else toast('Agrega una canción para comenzar.')}else{await api('/control',{playing:!state.playing});await sync()}}catch(e){toast(e.message)}};
$('volume').onchange=async e=>{try{await api('/control',{volume:Number(e.target.value)});if(host)player?.setVolume?.(Number(e.target.value))}catch(e){toast(e.message)}};
$('qr-retry').onclick=prepareInvite;
$('new-room').onclick=e=>{e.preventDefault();location.href=(accountMode||playerMode)?'/app':'/'};
$('copy').onclick=async()=>{if(!state?.invite?.active)return;try{await navigator.clipboard.writeText(inviteLink());toast('Enlace copiado')}catch{toast('Copia este enlace: '+inviteLink())}};
async function selectSong(song){
 if(busy)return;busy=true;
 try{await api('/select',{songId:song.id});await sync();toast('Seleccionada: '+song.title)}catch(e){toast(e.message)}finally{busy=false}
}
// Arrastrar para reordenar: puntero (dedo o mouse) sobre el asa ⠿; con teclado, flechas arriba/abajo.
let dragging=null,pendingPlaylist=null;
async function moveSong(songId,beforeId){try{await api('/move-song',{songId,beforeId:beforeId||null})}catch(e){toast(e.message)}finally{await sync()}}
function songAfter(li){return li.nextElementSibling?.dataset.songId||null}
function startDrag(event,li){
 if(event.button>0)return;event.preventDefault();const list=$('queue'),handle=event.currentTarget;try{handle.setPointerCapture(event.pointerId)}catch{}
 const original=songAfter(li),rect=li.getBoundingClientRect();dragging={li,offset:event.clientY-rect.top};li.classList.add('dragging');document.body.classList.add('is-dragging');
 const scroller=(()=>{for(let n=list;n&&n!==document.body;n=n.parentElement){const o=getComputedStyle(n).overflowY;if((o==='auto'||o==='scroll')&&n.scrollHeight>n.clientHeight)return n}return document.scrollingElement})();
 const edge=()=>{const box=scroller===document.scrollingElement?{top:0,bottom:innerHeight}:scroller.getBoundingClientRect();if(dragging.y<box.top+40)scroller.scrollTop-=12;else if(dragging.y>box.bottom-40)scroller.scrollTop+=12};let timer=setInterval(()=>{if(dragging?.y!=null){edge();place(dragging.y)}},50);
 const place=y=>{const others=[...list.children].filter(x=>x!==li);const target=others.find(x=>{const r=x.getBoundingClientRect();return y<r.top+r.height/2});if(target){if(target!==li.nextElementSibling)list.insertBefore(li,target)}else if(li!==list.lastElementChild)list.append(li)};
 const move=e=>{dragging.y=e.clientY;place(e.clientY)};
 const end=e=>{clearInterval(timer);handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end);li.classList.remove('dragging');document.body.classList.remove('is-dragging');dragging=null;
  const now=songAfter(li);if(e.type!=='pointercancel'&&now!==original)moveSong(li.dataset.songId,now);else if(pendingPlaylist){const d=pendingPlaylist;pendingPlaylist=null;renderPlaylist(d)}};
 handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end)}
function keyMove(event,li){const up=event.key==='ArrowUp',down=event.key==='ArrowDown';if(!up&&!down)return;event.preventDefault();
 if(up&&li.previousElementSibling)moveSong(li.dataset.songId,li.previousElementSibling.dataset.songId);else if(down&&li.nextElementSibling)moveSong(li.dataset.songId,songAfter(li.nextElementSibling))}
function renderPlaylist(data){
 if(dragging){pendingPlaylist=data;return}pendingPlaylist=null;
 const all=data.queue.map(song=>({...song,current:song.id===data.current?.id}));
 $('total').textContent=all.length+' temas';$('queueempty').hidden=all.length>0;const scrollTop=$('queue').scrollTop;
 $('queue').replaceChildren(...all.map(song=>{const li=document.createElement('li'),row=document.createElement('div'),button=document.createElement('button'),img=document.createElement('img'),text=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('small'),menu=document.createElement('button');row.className='song-row'+(song.current?' is-current':'');button.type='button';button.className='queue-song track-select';button.setAttribute('aria-label',(song.current?'Ahora suena: ':'Reproducir: ')+song.title);button.setAttribute('aria-pressed',String(song.current));if(song.current)button.setAttribute('aria-current','true');img.src='https://i.ytimg.com/vi/'+song.video+'/mqdefault.jpg';img.alt='';text.className='queue-song-text';title.textContent=song.title;const selectable=manager||can('select');detail.textContent=song.current?(data.playing?'Ahora suena':'Seleccionada · en pausa'):selectable?'Toca para reproducir':song.fallback?'De una playlist':'En la lista';text.append(title,detail);button.append(img,text);button.onclick=()=>{if(selectable)selectSong(song)};if(!selectable)button.setAttribute('aria-label',song.title);menu.hidden=!songActions(song).length;menu.type='button';menu.className='song-options';menu.textContent='⋮';menu.setAttribute('aria-label','Opciones de '+song.title);menu.setAttribute('aria-haspopup','dialog');menu.onclick=()=>openSongMenu(song);li.dataset.songId=song.id;if((manager||can('reorder'))&&all.length>1){const grip=document.createElement('button');grip.type='button';grip.className='song-grip';grip.textContent='⠿';grip.setAttribute('aria-label','Mover '+song.title+' (arrastra o usa las flechas)');grip.onpointerdown=e=>startDrag(e,li);grip.onkeydown=e=>keyMove(e,li);row.append(grip)}row.append(button,menu);li.append(row);return li}));
 $('queue').scrollTop=scrollTop;
 const image=$('now-cover');image.hidden=!data.current;if(data.current){image.src='https://i.ytimg.com/vi/'+data.current.video+'/hqdefault.jpg';image.alt='Miniatura de '+data.current.title}$('now-placeholder').hidden=!!data.current;
}

async function rejoin(){if(manager||totemMode||rejoin.busy)return;rejoin.busy=true;try{await api('/join',{invite:storedInvite()});joined=true;await sync()}catch(e){if(e.code!=='INVITE_ENDED')toast(e.message)}finally{rejoin.busy=false}}
function storedInvite(){try{return localStorage.getItem('spoticola-invite-'+roomId)||''}catch{return ''}}
function applyPermissions(){const guest=!manager;$('play').hidden=guest&&!can('playback');$('next').hidden=guest&&!can('skip');$('volume').parentElement.hidden=guest&&!can('volume');$('hostcontrols').hidden=guest&&!can('playback')&&!can('skip')&&!can('volume');for(const id of ['auto-playlist-add','saved-playlist-add'])$(id).hidden=guest&&!can('playlist')}
async function sync(){if(!roomId||$('expired').hidden===false)return;if(!manager&&!joined){if(!totemMode&&deviceToken)rejoin();return}try{const d=await api();state=d;offset=d.now-Date.now();lastSyncAt=Date.now();applyPermissions();if(manager&&(d.invite?.token||'')!==shownInvite)prepareInvite();$('connection').textContent='● Conectado';$('welcome').hidden=true;$('room').hidden=false;$('roomname').textContent=d.name;$('role').textContent=host?'PC REPRODUCTORA DE TU SALA':manager?'TU SALA · PANEL PERSONAL':totemMode?'TÓTEM · PIDE TU CANCIÓN':'APP PÚBLICA · CONTROL REMOTO';if(host&&!d.isPlayer)stopBoundPlayer('Esta sala ya no está vinculada a esta PC.');$('player-connection').textContent=d.playerConnected?'PC reproductora conectada: '+(d.playerName||'Propietario'):'PC reproductora desconectada. El propietario debe activarla.';$('play').innerHTML=d.playing?'<svg class="btn-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.3"/><rect x="13.5" y="5" width="4" height="14" rx="1.3"/></svg><span class="btn-text"> Pausar</span>':'<svg class="btn-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><path d="M8 5.6v12.8a1 1 0 0 0 1.53.85l10.1-6.4a1 1 0 0 0 0-1.7L9.53 4.75A1 1 0 0 0 8 5.6z"/></svg><span class="btn-text"> Reproducir</span>';$('play').classList.toggle('is-playing',!!d.playing);$('play').setAttribute('aria-label',d.playing?'Pausar':'Reproducir');if(document.activeElement!==$('volume'))$('volume').value=d.volume;$('title').textContent=d.current?.title||'Dale ritmo a la sala';$('status').textContent=d.current?(d.playing?'● Reproduciendo':'En pausa'):'Esperando música';renderPlaylist(d);
 if(!host){$('video').hidden=true;$('mobile-now').hidden=false;$('subtitle').textContent=totemMode?'Busca tu canción arriba y tócala para agregarla a la lista.':'Controla la música de la sala desde tu teléfono.'}
 if(manager&&(!sync.settingsAt||Date.now()-sync.settingsAt>10000)){sync.settingsAt=Date.now();refreshSettings().catch(e=>toast(e.message))}
 if(host&&ready&&activated){
 if(playbackError&&playbackError.id!==d.current?.id){playbackError=null;$('player-error').hidden=true}
 if(playbackError){if(d.playing&&playbackError.paused){playbackError=null;loaded='';$('player-error').hidden=true}else{$('status').textContent='Error '+playbackError.code;return}}
 player.setVolume(d.volume);if(d.current){$('empty').hidden=true;
  // Posición según el reloj del servidor, para que la PC y las TVs de la sala suenen igual.
  const target=()=>!d.startedAt?0:d.playing?Math.max(0,(Date.now()+offset-d.startedAt)/1000):(d.pausedPos||0)/1000;
  if(loaded!==d.current.id){loaded=d.current.id;sync.seekAt=Date.now();$('player-error').hidden=true;if(d.playing)player.loadVideoById({videoId:d.current.video,startSeconds:target()});else player.cueVideoById({videoId:d.current.video,startSeconds:target()})}else{const ps=player.getPlayerState();if(d.playing&&(ps===0||ps===2||ps===5))player.playVideo();if(!d.playing&&ps===1)player.pauseVideo();if(d.playing&&ps===1&&d.startedAt&&Date.now()-(sync.seekAt||0)>4000&&Math.abs(player.getCurrentTime()-target())>2){player.seekTo(target()+.25,true);sync.seekAt=Date.now()}}}else{loaded='';player.stopVideo();$('empty').hidden=false;if(d.queue.length&&!busy)await advance()}}
 }catch(e){$('connection').textContent='○ Sin conexión';if(e.code==='JOIN_REQUIRED'&&!manager&&!totemMode){rejoin();return}if(!manager&&!joined&&!totemMode){$('room').hidden=true;$('public-entry').hidden=false;$('join-error').textContent=e.message;$('retry-join').hidden=false}if(!state)toast(e.message)}}
let playbackError=null;
function playerErrorInfo(code){
 const messages={2:'El enlace contiene un identificador de video inválido.',5:'YouTube no pudo reproducir el video en este navegador (error del reproductor HTML5).',100:'El video fue eliminado, es privado o ya no está disponible.',101:'El propietario no permite reproducir este video fuera de YouTube.',150:'El propietario no permite reproducir este video fuera de YouTube.',153:'YouTube no pudo identificar esta página. Prueba abrir el panel en Chrome o Edge y reintenta.'};
 return messages[code]||'YouTube devolvió un error de reproducción. Reintenta o prueba otro video.';
}
function showPlayerError(code){
 $('player-error').hidden=false;$('player-error-message').textContent='YouTube · error '+code+': '+playerErrorInfo(code)+' La canción se conserva y la cola no se saltará automáticamente.';
 const video=state?.current?.video;$('open-youtube').href=video?'https://www.youtube.com/watch?v='+encodeURIComponent(video):'https://www.youtube.com/';
}
async function handlePlayerError(event){
 if(!host||!state?.current||!activated||!loaded)return;const code=Number(event.data)||'desconocido';
 playbackError={code,id:state?.current?.id||null,paused:false};
 console.error('SpotiCola: error de YouTube',code,state?.current?.video||'sin video');
 showPlayerError(code);$('status').textContent='Error '+code;
 try{await api('/control',{playing:false});if(playbackError)playbackError.paused=true;await sync()}catch(e){toast(e.message)}
}
async function retryPlayer(){playbackError=null;loaded='';$('player-error').hidden=true;activated=true;try{await api('/control',{playing:true});await sync()}catch(e){toast(e.message)}}
$('retry-player').onclick=retryPlayer;
function setupPlayer(){
 const initialize=()=>{
  const frame=document.createElement('iframe');frame.id='youtube';frame.title='Reproductor de YouTube';frame.width='100%';frame.height='100%';frame.referrerPolicy='strict-origin-when-cross-origin';frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';frame.allowFullscreen=true;
  const embed=new URL('https://www.youtube.com/embed/'+(state?.current?.video||''));
  embed.search=new URLSearchParams({enablejsapi:'1',origin:location.origin,widget_referrer:location.href,playsinline:'1',autoplay:'0'});frame.src=embed.href;
  $('youtube').replaceWith(frame);
  player=new YT.Player('youtube',{events:{onReady:()=>{ready=true;sync()},onStateChange:e=>{if(e.data===0&&loaded&&!playbackError)advance()},onAutoplayBlocked:()=>{$('player-error').hidden=false;$('player-error-message').textContent='El navegador bloqueó el inicio con sonido. Pulsa reproducir directamente en el video de esta PC. La cola se conserva.';},onError:handlePlayerError}});
 };
 window.onYouTubeIframeAPIReady=initialize;
 if(window.YT?.Player){initialize();return}
 if(!document.getElementById('youtube-api')){const s=document.createElement('script');s.id='youtube-api';s.src='https://www.youtube.com/iframe_api';s.onerror=()=>{showPlayerError('conexión');toast('No se pudo cargar YouTube. Comprueba internet.')};document.head.append(s)}
}

// Con avisos en vivo (SSE) basta una consulta de respaldo cada 30 s; sin ellos, cada 2 s.
let live=null,lastSyncAt=0;
const poll=setInterval(()=>{if(live?.connected&&Date.now()-lastSyncAt<30000)return;sync()},2000);setInterval(()=>{if(!state)return;const expires=state.invite?.expires;if(!expires){$('countdown').textContent=manager?'SIN QR':'--:--:--';return}const remaining=expires-(Date.now()+offset);if(remaining<=0){if(!manager&&!totemMode){expire('INVITE_ENDED');return}$('countdown').textContent='VENCIDO';return}$('countdown').textContent=formatRemaining(remaining)},1000);
function liveEvents(url,onEvent){let connected=false,stopped=false,retry=1000,controller=null;(async()=>{while(!stopped){try{controller=new AbortController();const r=await fetch(url,{headers:{...deviceHeaders()},cache:'no-store',signal:controller.signal});if(r.status>=400&&r.status<500){onEvent('revoked');if(r.status!==429)break}if(!r.ok||!r.body)throw Error();connected=true;retry=1000;onEvent('open');const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();let buf='';for(;;){const {value,done}=await reader.read();if(done)break;buf+=value;let i;while((i=buf.indexOf('\n\n'))>=0){const line=buf.slice(0,i).split('\n').find(l=>l.startsWith('event:'));buf=buf.slice(i+2);if(line)onEvent(line.slice(6).trim())}}}catch{}connected=false;if(stopped)break;await new Promise(r=>setTimeout(r,retry));retry=Math.min(30000,retry*2)}})();return {get connected(){return connected},stop(){stopped=true;controller?.abort()}}}
function startLive(){live?.stop();live=liveEvents(totemMode?'/api/screens/events':'/api/rooms/'+roomId+'/events',event=>{if(event==='screen'&&totemMode){checkTotemAssignment();return}if(event==='open')return;sync();if(manager&&$('settings-dialog').open)refreshRoomAdmin().catch(()=>{})})}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};window.addEventListener('offline',()=>{if(host)stopBoundPlayer('La PC quedó sin conexión. Reactiva el reproductor cuando vuelva internet.');$('connection').textContent='○ Sin conexión';toast('Necesitas internet para compartir la cola y reproducir YouTube.')});if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
let searching=false,searchPage=0,searchProvider='auto',searchTerm='',shownVideos=new Set();
function decodeTitle(value){const el=document.createElement('textarea');el.innerHTML=value;return el.value}
async function searchSongsPage(append=false){
 if(typeof showRoomView==='function')showRoomView('results');
 if(searching)return;const q=append?searchTerm:$('query').value.trim();if(q.length<2)return toast('Escribe al menos dos caracteres.');
 const external=$('youtube-search');external.href='https://www.youtube.com/results?search_query='+encodeURIComponent(q);external.hidden=false;
 if(!append){searchPage=0;searchProvider='auto';searchTerm=q;shownVideos=new Set();$('search-results').replaceChildren()}const page=searchPage+1;
 searching=true;$('search').querySelector('button').disabled=true;$('search-message').textContent='Buscando canciones…';$('search-more-results').disabled=true;
 try{const r=await fetch('/api/rooms/'+roomId+'/search?q='+encodeURIComponent(q)+'&page='+page+'&provider='+searchProvider,{cache:'no-store',headers:deviceHeaders()});const data=await r.json();if(!r.ok){if(r.status===410)expire();throw Error(data.error)}$('search-message').textContent=data.items.length?'Elige una canción para agregarla a la cola.':'No se encontraron canciones. Prueba otro nombre.';
 searchPage=page;searchProvider=data.provider||'auto';$('search-more-results').hidden=page>=5||!(data.hasMore??data.items.length>=10);
 for(const item of data.items){if(shownVideos.has(item.video))continue;shownVideos.add(item.video);
  const button=document.createElement('button');button.type='button';button.className='queue-song song-row search-song';
  const img=document.createElement('img');img.src='https://i.ytimg.com/vi/'+item.video+'/mqdefault.jpg';img.alt='';
  const text=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('small'),action=document.createElement('span');
  text.className='queue-song-text';title.textContent=decodeTitle(item.title);detail.textContent='Toca para agregar';text.append(title,detail);
  action.className='queue-song-action';action.textContent='+';action.setAttribute('aria-hidden','true');
  button.setAttribute('aria-label','Agregar '+title.textContent);button.append(img,text,action);
  button.onclick=async()=>{button.disabled=true;try{await api('/songs',{video:item.video,title:title.textContent});toast('Canción agregada a la cola');await sync()}catch(e){toast(e.message)}finally{button.disabled=false}};
  $('search-results').append(button);
 }

 await loadAutomaticPlaylists().catch(()=>{});
 }catch(e){$('search-message').textContent=e.message}finally{searching=false;$('search').querySelector('button').disabled=false;$('search-more-results').disabled=false}
}
$('search').onsubmit=e=>{e.preventDefault();return searchSongsPage()};$('search-more-results').onclick=()=>searchSongsPage(true);


let authenticated=false,needsSetup=false,joined=false,deviceToken='',joining=false;
function newDeviceToken(){const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)}
let screenToken='',totemRoom=null;
function deviceHeaders(){return totemMode&&screenToken?{'X-Screen-Token':screenToken}:deviceToken?{'X-Device-Token':deviceToken}:{}}
async function adminRequest(path,body){const r=await fetch('/api/admin/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error);return data}
$('login-form').onsubmit=async e=>{e.preventDefault();const password=$('admin-password').value;if(needsSetup&&password!==$('confirm-password').value)return toast('Las claves no coinciden.');e.submitter.disabled=true;try{if(needsSetup)await adminRequest('setup',{password});await adminRequest('login',{password});$('login-form').reset();location.reload()}catch(e){toast(e.message)}finally{e.submitter.disabled=false}};
$('logout').onclick=async()=>{try{await adminRequest('logout',{});player?.stopVideo?.();location.reload()}catch(e){toast(e.message)}};
$('join-form').onsubmit=e=>{e.preventDefault();const value=$('room-link').value.trim();let id=value,invite='';try{const link=new URL(value);id=link.searchParams.get('room')||value;invite=link.searchParams.get('invite')||''}catch{}if(!/^[a-f0-9]{16}$/.test(id))return toast('Pega el enlace completo del QR.');location.href='/?room='+id+(/^[a-f0-9]{32}$/.test(invite)?'&invite='+invite:'')};
$('retry-join').onclick=()=>boot().catch(e=>toast(e.message));
$('leave-room').onclick=async()=>{try{await api('/leave',{});joined=false;location.href='/'}catch(e){toast(e.message)}};
$('settings-form').onsubmit=async e=>{e.preventDefault();try{await api('/settings',{maxDevices:Number($('max-devices').value)});toast('Límite de dispositivos guardado.');await refreshSettings()}catch(e){toast(e.message)}};
async function refreshSettings(){if(!manager||!roomId)return;const keys=await accountRequest('search-status');$('search-key-status').textContent='Búsqueda oficial · Principal: '+(keys.primaryConfigured?'configurada':'sin clave')+' · Secundaria: '+(keys.secondaryConfigured?'configurada':'sin clave')+' · Modo: '+keys.mode;const d=await api('/settings');$('device-count').textContent=d.connected+' / '+d.maxDevices+' dispositivos conectados';if(document.activeElement!==$('max-devices'))$('max-devices').value=d.maxDevices}
$('activate-host').onclick=()=>claimPlayer();
async function openLocalPlayer(event){event.preventDefault();if(!manager||!roomId)return;const button=$('open-player');if(button.getAttribute('aria-disabled')==='true')return;button.setAttribute('aria-disabled','true');try{playerMode=true;document.body.classList.add('player-view');updateShell();history.replaceState(null,'','/player?room='+roomId);button.hidden=true;$('activate-host').hidden=false;await claimPlayer()}finally{button.removeAttribute('aria-disabled')}}
$('open-player').onclick=openLocalPlayer;

let metricsTimer=null;
function tableRow(values){const tr=document.createElement('tr');for(const value of values){const td=document.createElement('td');td.textContent=String(value);tr.append(td)}return tr}
async function loadMetrics(){
 const client=$('metrics-client').value,api=$('metrics-api').value;const data=await adminRequest('metrics?'+new URLSearchParams({client,api}));
 const fill=(select,options,value,empty)=>{select.replaceChildren();const first=document.createElement('option');first.value='';first.textContent=empty;select.append(first);for(const o of options){const option=document.createElement('option');option.value=o.value;option.textContent=o.text;select.append(option)}if([...select.options].some(o=>o.value===value))select.value=value};
 fill($('metrics-client'),data.clients.map(c=>({value:c.id,text:c.name+' (@'+c.username+')'})),client,'Todos los clientes');
 fill($('metrics-api'),data.apis.map(a=>({value:a.apiId,text:displayApiSlot(a.slot)+' · '+a.projectLabel+' · '+a.apiId.slice(-6)})),api,'Todas las API');
 const selected=data.apis.filter(a=>!api||a.apiId===api);const one=selected.length===1?selected[0]:null,usage=data.totals;
 const metrics=[['Búsquedas por YouTube Music (sin cuota oficial)',null,usage.ytmusicToday],['Detalles de videos hoy (videos.list)',null,usage.videoDetailsToday],['Páginas de playlists hoy (playlistItems.list)',null,usage.playlistItemsToday],['Search Queries per day',one?.dailyLimit,usage.requestsToday],['Search Queries per minute',one?.minuteLimit,usage.requestsMinute],['Queries per day (otras operaciones)',10000,usage.generalRequestsToday],['Queries per minute (otras operaciones)',1800000,usage.generalRequestsMinute],['Video Batch Get Stats Queries per day',10000,'0 observado · no utilizado'],['Video Batch Get Stats Queries per minute',600,'0 observado · no utilizado'],['Video Uploads per day',100,'0 observado · no utilizado'],['Video Uploads per minute',100,'0 observado · no utilizado'],['Queries per minute per user',180000,'No aplica: no usa identidad OAuth de Google']];
 $('metrics-body').replaceChildren(...metrics.map(([name,limit,used])=>tableRow([name,limit?limit.toLocaleString('es'):(name.includes('videos.list')||name.includes('playlistItems.list')?'Depósito general':'Selecciona una API'),typeof used==='number'?used.toLocaleString('es'):used,typeof used==='number'&&limit?(used/limit*100).toFixed(1)+'%':'—'])));
 $('metrics-notice').textContent=data.notice+' Día: '+new Date(data.windowStart).toLocaleDateString('es',{timeZone:'America/Los_Angeles'})+' (Pacífico). '+(data.firstRecordedAt?'Registro iniciado: '+new Date(data.firstRecordedAt).toLocaleString('es')+'.':'Aún no hay llamadas registradas.');
 $('metrics-extras').textContent='Caché: '+usage.cacheHits+' · Errores: '+usage.errors+(one?' · Proyecto seleccionado: '+one.projectRequestsToday+' búsquedas y '+one.projectGeneralRequestsToday+' llamadas generales observadas hoy (todas sus claves y clientes).':' · Selecciona una clave para ver el porcentaje de su límite compartido.');
 $('metrics-clients').replaceChildren(...data.byClient.map(r=>tableRow([r.client+' (@'+r.username+')',displayApiSlot(r.slot)+' · '+r.projectLabel,r.requestsToday+' búsquedas · '+r.generalRequestsToday+' generales',r.requestsMinute,r.cacheHits,r.errors])));
 if(!data.byClient.length)$('metrics-clients').append(tableRow(['Sin consumo registrado para este filtro.','','','','','']));
 await loadSearchInsights();await loadQuotaControls();
}
$('metrics-client').onchange=()=>loadMetrics().catch(e=>toast(e.message));$('metrics-api').onchange=()=>loadMetrics().catch(e=>toast(e.message));$('refresh-metrics').onclick=()=>loadMetrics().catch(e=>toast(e.message));
function adminUserRow(user){
 const row=document.createElement('div');row.className='platform-room admin-user';const text=document.createElement('span');text.textContent=user.name+' · @'+user.username+' · '+(user.enabled?'Activa':'Deshabilitada');
 const toggle=document.createElement('button');toggle.type='button';toggle.textContent='Cambiar contraseña';
 const form=document.createElement('form');form.className='admin-password';form.hidden=true;
 const field=(label,auto)=>{const input=document.createElement('input');input.type='password';input.required=true;input.minLength=10;input.maxLength=200;input.autocomplete=auto;input.placeholder=label;input.setAttribute('aria-label',label+' para @'+user.username);return input};
 const first=field('Nueva contraseña (mín. 10)','new-password'),second=field('Repítela','new-password');const save=document.createElement('button');save.className='primary';save.textContent='Guardar';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
 const close=()=>{form.hidden=true;form.reset();toggle.hidden=false};
 toggle.onclick=()=>{form.hidden=false;toggle.hidden=true;first.focus()};cancel.onclick=close;
 form.onsubmit=async event=>{event.preventDefault();if(first.value!==second.value){toast('Las contraseñas no coinciden.');second.focus();return}save.disabled=true;try{await adminRequest('users/'+user.id+'/password',{password:first.value});close();toast('Contraseña de @'+user.username+' cambiada. Se cerraron sus sesiones.')}catch(e){toast(e.message)}finally{save.disabled=false}};
 form.append(first,second,save,cancel);row.append(text,toggle,form);return row}
async function loadPlatform(){
 const [roomsData,usersData]=await Promise.all([adminRequest('rooms'),adminRequest('users')]);
 $('platform-summary').textContent=usersData.users.length+' clientes · '+roomsData.rooms.length+' salas activas · '+roomsData.rooms.filter(r=>r.playerConnected).length+' PC reproductoras conectadas';
 $('platform-users').replaceChildren(...usersData.users.map(adminUserRow));
 if(!usersData.users.length)$('platform-users').textContent='Todavía no hay cuentas. Cada cliente puede registrarse en /app.';
 $('platform-rooms').replaceChildren(...roomsData.rooms.map(room=>{const row=document.createElement('div');row.className='platform-room';const text=document.createElement('span');text.textContent=room.name+' · '+(room.username?'@'+room.username:'Sala anterior sin propietario')+' · '+(room.playerConnected?'PC conectada':'sin reproductor');row.append(text);
  if(!room.user_id&&usersData.users.length){const select=document.createElement('select');select.setAttribute('aria-label','Asignar propietario a '+room.name);for(const user of usersData.users){const option=document.createElement('option');option.value=user.id;option.textContent=user.name+' (@'+user.username+')';select.append(option)}const assign=document.createElement('button');assign.textContent='Asignar sala anterior';assign.onclick=async()=>{try{await adminRequest('rooms/'+room.id+'/assign',{userId:select.value});await loadPlatform()}catch(e){toast(e.message)}};row.append(select,assign)}
  const close=document.createElement('button');close.textContent='Cerrar sala';close.onclick=async()=>{if(!confirm('¿Cerrar la sala '+room.name+' y detener su sesión?'))return;try{await adminRequest('rooms/'+room.id+'/close',{});await loadPlatform()}catch(e){toast(e.message)}};row.append(close);return row}));
 if(!roomsData.rooms.length)$('platform-rooms').textContent='No hay salas activas.';
 await loadMetrics();if(!metricsTimer)metricsTimer=setInterval(()=>loadMetrics().catch(()=>{}),30000);
}

let currentAccount=null,manager=false,registerMode=false,playerToken='',lastHeartbeat=0,heartbeatBusy=false;
function accountRequest(path,body){return jsonRequest('/api/account/'+path,body)}
async function jsonRequest(url,body){const r=await fetch(url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok){const error=Error(data.error);error.code=data.code;throw error}return data}
function setAccountForm(register){registerMode=register;$('account-name-wrap').hidden=!register;$('account-submit').textContent=register?'Crear mi cuenta':'Iniciar sesión';$('account-password').autocomplete=register?'new-password':'current-password';$('show-login').classList.toggle('primary',!register);$('show-register').classList.toggle('primary',register)}
$('show-login').onclick=()=>setAccountForm(false);$('show-register').onclick=()=>setAccountForm(true);
$('account-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{await accountRequest(registerMode?'register':'login',{username:$('account-username').value,password:$('account-password').value,name:$('account-name').value});$('account-form').reset();location.reload()}catch(e){toast(e.message)}finally{e.submitter.disabled=false}};
$('account-logout').onclick=async()=>{try{if(host)await api('/player-release',{});await accountRequest('logout',{});stopBoundPlayer();location.href='/app'}catch(e){toast(e.message)}};
$('new-user-room').onclick=()=>{location.href='/app?new=1'};
function stopBoundPlayer(message){host=false;activated=false;ready=false;loaded='';playbackError=null;try{player?.stopVideo?.();player?.destroy?.()}catch{}player=null;if(!$('youtube')){const placeholder=document.createElement('div');placeholder.id='youtube';$('video').prepend(placeholder)}$('video').hidden=true;$('mobile-now').hidden=false;$('activate-host').hidden=!playerMode;$('activate-host').textContent='Activar música en esta PC';$('release-player').hidden=true;if(message)toast(message)}
async function claimPlayer(force=false){
 if(!manager||!playerMode)return;playerToken=sessionStorage.getItem('spoticola-player-'+roomId)||newDeviceToken();sessionStorage.setItem('spoticola-player-'+roomId,playerToken);
 try{await api('/player-claim',{force,name:'PC de '+currentAccount.name});host=true;activated=true;lastHeartbeat=Date.now();$('video').hidden=false;$('mobile-now').hidden=true;$('takeover-player').hidden=true;$('release-player').hidden=false;$('activate-host').textContent='Reproductor vinculado a esta PC';if(!player)setupPlayer();await sync()}catch(e){if(e.code==='PLAYER_BUSY')$('takeover-player').hidden=false;toast(e.message)}
}
$('takeover-player').onclick=()=>claimPlayer(true);$('release-player').onclick=async()=>{try{await api('/player-release',{});stopBoundPlayer('Reproductor desconectado de esta PC.')}catch(e){toast(e.message)}};
setInterval(async()=>{if(!host||heartbeatBusy)return;heartbeatBusy=true;try{await api('/player-heartbeat',{});lastHeartbeat=Date.now()}catch(e){if(e.code==='PLAYER_REVOKED'||Date.now()-lastHeartbeat>120000)stopBoundPlayer(e.message)}finally{heartbeatBusy=false}},8000);
async function boot(){
 document.body.classList.toggle('player-view',playerMode);updateShell();$('account-entry').hidden=true;
 const guestView=!adminMode&&!accountMode&&!playerMode&&!!roomId;document.body.classList.toggle('guest-view',guestView);if(guestView){$('role').hidden=true;$('header-status').append($('countdown').parentElement)}
 for(const id of ['expired','welcome','admin-auth','public-entry','room','account-auth','account-toolbar','platform-panel'])$(id).hidden=true;
 if(totemMode&&!await setupTotem())return;
 if(adminMode){
  const session=await adminRequest('session');authenticated=session.authenticated;needsSetup=!session.configured;
  if(!authenticated){$('admin-auth').hidden=false;$('auth-title').textContent=needsSetup?'Configura el administrador del servicio':'Administrador del servicio';$('auth-info').textContent=needsSetup?(session.setupAllowed?'Define la clave del administrador. Las cuentas de los clientes son independientes.':'Configura la clave ejecutando npm run setup-admin en el servidor.'):'Acceso reservado al propietario del servicio.';$('login-form').hidden=needsSetup&&!session.setupAllowed;$('confirm-wrap').hidden=!needsSetup;$('confirm-password').required=needsSetup;$('admin-password').minLength=needsSetup?10:1;return}
  $('logout').hidden=false;$('platform-panel').hidden=false;await loadPlatform();return;
 }
 if(accountMode||playerMode){
  const session=await accountRequest('session');currentAccount=session.user;
  if(!session.authenticated){$('account-auth').hidden=false;$('show-register').hidden=!session.registrationEnabled;setAccountForm(false);return}
  manager=true;document.body.classList.add('account-view');document.querySelector('header').insertBefore(document.querySelector('.account-top'),$('install'));$('account-toolbar').hidden=false;$('account-label').textContent='Cuenta: '+currentAccount.name;$('account-label').title=currentAccount.name;
  const data=await accountRequest('rooms');const requested=new URLSearchParams(location.search).get('room'),saved=localStorage.getItem('spoticola-room-'+currentAccount.id);
  $('my-rooms').replaceChildren(...data.rooms.map(r=>{const a=document.createElement('a');a.href='/app?room='+r.id;a.textContent=r.name+(r.playerConnected?' · PC conectada':' · sin reproductor');return a}));
  if(new URLSearchParams(location.search).has('new')){roomId=null;$('welcome').hidden=false;return}
  if(requested&&!data.rooms.some(r=>r.id===requested)){toast('Esta sala no pertenece a tu cuenta.');$('welcome').hidden=false;return}
  roomId=requested||data.rooms.find(r=>r.id===saved)?.id||data.rooms[0]?.id;
  if(!roomId){$('welcome').hidden=false;return}for(const link of $('my-rooms').querySelectorAll('a'))if(new URL(link.href).searchParams.get('room')===roomId)link.setAttribute('aria-current','page');localStorage.setItem('spoticola-room-'+currentAccount.id,roomId);
 }else if(!totemMode){
  const session=await accountRequest('session');$('account-entry').textContent=session.authenticated?'Mi panel':'Entrar';$('account-entry').hidden=guestView;
  if(!roomId){$('public-entry').hidden=false;return}deviceToken=localStorage.getItem('spoticola-device-'+roomId)||newDeviceToken();localStorage.setItem('spoticola-device-'+roomId,deviceToken);
  const invite=new URLSearchParams(location.search).get('invite');if(/^[a-f0-9]{32}$/.test(invite||''))localStorage.setItem('spoticola-invite-'+roomId,invite);
  try{await api('/join',{invite:storedInvite()});joined=true;history.replaceState(null,'','/?room='+roomId)}catch(e){if(e.code==='INVITE_ENDED')return;$('public-entry').hidden=false;$('join-error').textContent=e.message;$('retry-join').hidden=false;return}
 }
 $('open-settings').hidden=!manager;$('open-invite').hidden=!manager;$('room').hidden=false;for(const id of ['settings','permissions-panel','screens-panel','media-panel','danger-panel'])$(id).hidden=!manager;$('share-panel').hidden=!manager;$('leave-room').hidden=manager;$('activate-host').hidden=!playerMode;$('activate-host').textContent='Activar música en esta PC';$('open-player').hidden=!manager||playerMode;$('open-player').href='/player?room='+roomId;
 $('video').hidden=true;$('mobile-now').hidden=false;await sync();startLive();await loadPlaylists();
}

// --- Tótem: tablet fija vinculada con código, sin depender del QR de invitación ---
async function screenRequest(path,body){const r=await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:{'Content-Type':'application/json','X-Screen-Token':screenToken},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.error||'No se pudo conectar con el servidor.');e.code=d.code;e.status=r.status;throw e}return d}
async function screenState(){try{return await screenRequest('/api/screens/state')}catch(e){if(e.status===401)return screenRequest('/api/screens/hello',{model:(new URLSearchParams(location.search).get('model')||navigator.userAgent).slice(0,80)});throw e}}
function showTotemPairing(st){$('screen-pair').hidden=false;$('room').hidden=true;
 if(!st.paired){$('screen-pair-title').textContent='Vincula esta tablet.';$('screen-code').hidden=false;$('screen-code').textContent=st.code?st.code.slice(0,3)+'-'+st.code.slice(3):'······';$('screen-pair-text').textContent='En el panel del propietario abre Configurar → Televisores y tótems, escribe este código y elige «Tótem».'}
 else{$('screen-pair-title').textContent=st.name||'Tótem listo';$('screen-code').hidden=true;$('screen-pair-text').textContent='Este tótem está vinculado. Asígnalo a una sala desde el panel para que tus clientes puedan pedir canciones.'}}
async function checkTotemAssignment(){try{const st=await screenState();if(st.paired&&st.role==='tv'){location.replace('/tv/?device='+encodeURIComponent(screenToken));return}const room=st.paired&&st.role==='kiosk'?st.room?.id||null:null;if(room!==totemRoom){location.reload();return}if(!room)showTotemPairing(st)}catch{}}
async function setupTotem(){const fromUrl=new URLSearchParams(location.search).get('device')||'';
 try{screenToken=/^[A-Za-z0-9-]{16,64}$/.test(fromUrl)?fromUrl:(localStorage.getItem('spoticola-screen')||'')}catch{}
 if(!/^[A-Za-z0-9-]{16,64}$/.test(screenToken))screenToken=newDeviceToken();try{localStorage.setItem('spoticola-screen',screenToken)}catch{}
 document.body.classList.add('totem-view','guest-view');$('install').hidden=true;
 let st;try{st=await screenState()}catch(e){showTotemPairing({paired:false});$('screen-pair-text').textContent=e.message;setTimeout(()=>location.reload(),10000);return false}
 if(st.paired&&st.role==='tv'){location.replace('/tv/?device='+encodeURIComponent(screenToken));return false}
 totemRoom=st.paired&&st.role==='kiosk'?st.room?.id||null:null;
 if(!totemRoom){showTotemPairing(st);live=liveEvents('/api/screens/events',()=>checkTotemAssignment());setInterval(()=>{if(!live.connected)checkTotemAssignment()},5000);return false}
 roomId=totemRoom;joined=true;$('header-status').append($('countdown').parentElement);
 // Tras 60 s sin uso vuelve al inicio para que el siguiente cliente no vea la búsqueda anterior.
 let idleTimer=0;const resetIdle=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>{$('query').value='';$('search-results').replaceChildren();$('search-message').textContent='Busca una canción y agrégala a la cola.';$('search-more-results').hidden=true;showRoomView('queue');for(const d of document.querySelectorAll('dialog[open]'))d.close();window.scrollTo(0,0);document.activeElement?.blur?.()},60000)};
 for(const type of ['pointerdown','keydown','input'])addEventListener(type,resetIdle,{passive:true});resetIdle();return true}

// --- Panel del propietario: permisos, televisores y tótems, biblioteca y eliminar sala ---
const PERMISSION_LABELS=[['skip','Pasar a la siguiente canción'],['select','Elegir una canción de la lista'],['remove','Quitar canciones'],['reorder','Reordenar la lista'],['playback','Pausar y reanudar'],['volume','Cambiar el volumen'],['playlist','Agregar playlists completas']];
let mediaItems=[];
function el(tag,props={},...children){const node=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='class')node.className=v;else if(k in node)node[k]=v;else node.setAttribute(k,v)}node.append(...children.filter(c=>c!=null&&c!==false));return node}
async function refreshRoomAdmin(){if(!manager||!roomId)return;
 const [settings,screens,media,pin]=await Promise.all([api('/settings'),accountRequest('screens'),accountRequest('media'),accountRequest('kiosk-pin')]);mediaItems=media.media;
 if(!$('permissions-form').contains(document.activeElement))$('permissions-body').replaceChildren(...PERMISSION_LABELS.map(([key,label])=>el('tr',{},el('td',{},label),...['guest','kiosk'].map(kind=>el('td',{},el('input',{type:'checkbox',id:'perm-'+kind+'-'+key,checked:!!settings.permissions[kind][key],'aria-label':label+(kind==='guest'?' · invitados':' · tótems')}))))));
 $('screens-count').textContent=screens.screens.length+' / '+screens.limit;
 $('screens-list').replaceChildren(...(screens.screens.length?screens.screens.map(renderScreen):[el('p',{class:'muted small'},'Todavía no hay pantallas vinculadas. Abre /tv en la TV o la app en la tablet y escribe aquí su código.')]));
 $('kiosk-pin-status').textContent=pin.hasPin?'PIN configurado. La app pide este PIN para salir del modo tótem.':'Sin PIN: cualquiera podría salir del modo tótem en la app. Configura uno.';
 $('media-usage').textContent=(media.used/1048576).toFixed(1)+' de '+Math.round(media.quota/1048576)+' MB';
 $('media-list').replaceChildren(...(mediaItems.length?mediaItems.map(m=>el('li',{},el('span',{},(m.type.startsWith('video/')?'🎞 ':'🖼 ')+m.name),el('small',{class:'muted'},(m.size/1048576).toFixed(1)+' MB'),el('a',{href:m.url,target:'_blank',rel:'noopener'},'Ver'),el('button',{type:'button',textContent:'Borrar',onclick:()=>deleteMedia(m)}))):[el('li',{class:'muted small'},'Tu biblioteca está vacía.')]));
 $('tv-url').textContent=location.origin+'/tv';
}
function renderScreen(s){const here=s.roomId===roomId,update=async(body,message)=>{try{await accountRequest('screens/'+s.id,body);if(message)toast(message);await refreshRoomAdmin()}catch(e){toast(e.message);await refreshRoomAdmin()}};
 const inRoom=el('label',{class:'check'},el('input',{type:'checkbox',checked:here,onchange:e=>update({roomId:e.target.checked?roomId:null},e.target.checked?s.name+' ahora muestra esta sala.':s.name+' quedó sin sala.')}),' En esta sala');
 const role=el('select',{'aria-label':'Rol de '+s.name,onchange:e=>update({role:e.target.value})},el('option',{value:'tv',selected:s.role==='tv'},'TV'),el('option',{value:'kiosk',selected:s.role==='kiosk'},'Tótem'));
 const tvOnly=s.role==='tv'?[el('label',{class:'check'},el('input',{type:'checkbox',checked:!s.muted,onchange:e=>update({muted:!e.target.checked})}),' Sonido'),el('select',{'aria-label':'Qué muestra '+s.name,onchange:e=>update(e.target.value==='room'?{source:'room'}:{source:'media',mediaId:e.target.value})},el('option',{value:'room',selected:s.source!=='media'},'♫ Música de la sala'),...mediaItems.map(m=>el('option',{value:m.id,selected:s.source==='media'&&s.mediaId===m.id},(m.type.startsWith('video/')?'🎞 ':'🖼 ')+m.name)))]:[];
 const where=s.roomId?(here?'En esta sala':'En: '+s.roomName):'Sin sala';
 return el('div',{class:'screen-item'+(here?' is-here':'')},
  el('div',{class:'screen-head'},el('strong',{},s.name),el('span',{class:'badge'},s.role==='kiosk'?'Tótem':'TV'),el('span',{class:'screen-status'+(s.online?' online':'')},s.online?'● Conectada':'○ Desconectada')),
  el('small',{class:'muted'},[where,s.model,s.error?'Último error de YouTube: '+s.error:''].filter(Boolean).join(' · ')),
  el('div',{class:'screen-actions'},inRoom,role,...tvOnly,el('button',{type:'button',textContent:'Renombrar',onclick:()=>{const name=prompt('Nombre de la pantalla',s.name);if(name&&name.trim())update({name:name.trim()})}}),el('button',{type:'button',textContent:'Desvincular',onclick:async()=>{if(!confirm('¿Desvincular '+s.name+'? Volverá a mostrar un código.'))return;try{await accountRequest('screens/'+s.id+'/unpair',{});await refreshRoomAdmin()}catch(e){toast(e.message)}}})))}
async function deleteMedia(m){if(!confirm('¿Borrar '+m.name+'? Las TVs que lo muestran volverán a la música.'))return;try{await accountRequest('media/'+m.id+'/delete',{});await refreshRoomAdmin();toast('Archivo borrado.')}catch(e){toast(e.message)}}
$('permissions-form').onsubmit=async e=>{e.preventDefault();const read=kind=>Object.fromEntries(PERMISSION_LABELS.map(([key])=>[key,$('perm-'+kind+'-'+key).checked]));try{await api('/permissions',{guest:read('guest'),kiosk:read('kiosk')});toast('Permisos guardados.');document.activeElement?.blur?.();await refreshRoomAdmin()}catch(err){toast(err.message)}};
$('pair-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{await accountRequest('screens/pair',{code:$('pair-code').value,role:$('pair-role').value,name:$('pair-name').value,roomId});$('pair-form').reset();toast('Pantalla vinculada a esta sala.');await refreshRoomAdmin()}catch(err){toast(err.message)}finally{e.submitter.disabled=false}};
$('kiosk-pin-form').onsubmit=async e=>{e.preventDefault();try{const r=await accountRequest('kiosk-pin',{pin:$('kiosk-pin').value.trim()});$('kiosk-pin').value='';toast(r.hasPin?'PIN guardado.':'PIN eliminado.');await refreshRoomAdmin()}catch(err){toast(err.message)}};
$('media-form').onsubmit=e=>{e.preventDefault();const file=$('media-file').files[0];if(!file)return;if(file.size>95*1048576)return toast('El archivo supera 95 MB.');const bar=$('media-progress'),button=e.submitter;button.disabled=true;bar.hidden=false;bar.value=0;
 const xhr=new XMLHttpRequest();xhr.open('POST','/api/account/media/upload');xhr.setRequestHeader('X-File-Name',encodeURIComponent(file.name));xhr.upload.onprogress=p=>{if(p.lengthComputable)bar.value=Math.round(p.loaded/p.total*100)};
 xhr.onloadend=async()=>{button.disabled=false;bar.hidden=true;let data={};try{data=JSON.parse(xhr.responseText)}catch{}if(xhr.status===201){$('media-form').reset();toast('Archivo subido. Elígelo en una TV para mostrarlo.');await refreshRoomAdmin().catch(()=>{})}else toast(data.error||'No se pudo subir el archivo.')};xhr.send(file)};
$('delete-room').onclick=async()=>{if(!confirm('¿Eliminar la sala «'+(state?.name||'')+'»? No se puede deshacer.'))return;try{await api('/delete',{});localStorage.removeItem('spoticola-room-'+currentAccount.id);location.href='/app'}catch(e){toast(e.message)}};

let searchHistoryPage=1,storedCachePage=1;
const displaySearchSource=value=>({ytmusic:'YouTube Music',api:'API oficial',cache:'Caché',catalog:'Catálogo',error:'Error',pending:'En curso'})[value]||value;
const displayApiSlot=value=>value==='unofficial'?'YouTube Music':value==='primary'?'Principal':value==='secondary'?'Secundaria':'—';
function displayDate(value){return new Date(value).toLocaleString('es')}
function emptyTable(body,columns,message){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=columns;td.textContent=message;tr.append(td);$(body).append(tr)}
function insightsParams(){return new URLSearchParams({client:$('metrics-client').value,api:$('metrics-api').value,period:$('history-period').value,q:$('history-query').value.trim(),source:$('history-source').value})}
async function loadSearchInsights(){
 const historyParams=insightsParams(),cacheParams=insightsParams();historyParams.set('page',searchHistoryPage);cacheParams.set('page',storedCachePage);cacheParams.set('state',$('cache-state').value);
 const [data,cache]=await Promise.all([adminRequest('search-insights?'+historyParams),adminRequest('search-cache?'+cacheParams)]);
 searchHistoryPage=data.pagination.page;storedCachePage=cache.pagination.page;
 const s=data.summary;const statRows=[['Búsquedas registradas',s.searches],['Llamadas oficiales intentadas',s.apiCalls],['Llamadas evitadas (mínimo)',s.callsAvoided],['Resueltas sin búsqueda oficial',s.reuseRate.toFixed(1)+'%']];
 $('insight-stats').replaceChildren(...statRows.map(([label,value])=>{const box=document.createElement('div'),name=document.createElement('span'),number=document.createElement('strong');name.textContent=label;number.textContent=typeof value==='number'?value.toLocaleString('es'):value;box.append(name,number);return box}));
 $('insight-note').textContent=data.notice+' Errores: '+s.errors+' · Sin resultados: '+s.emptyResults+' · Tiempo medio: '+s.averageMs+' ms.'+(data.firstRecordedAt?' Primer término registrado: '+displayDate(data.firstRecordedAt)+'.':' El registro de términos comienza con esta actualización.');
 $('popular-searches').replaceChildren(...data.popular.map(r=>tableRow([r.query,r.searches,r.cacheHits,r.clients])));if(!data.popular.length)emptyTable('popular-searches',4,'Todavía no hay búsquedas para estos filtros.');
 $('latest-searches').replaceChildren(...data.latest.map(r=>tableRow([displayDate(r.at),r.client||'Sin cuenta asignada',r.query,displaySearchSource(r.source),displayApiSlot(r.api_slot)])));if(!data.latest.length)emptyTable('latest-searches',5,'Todavía no hay búsquedas registradas.');
 $('all-searches').replaceChildren(...data.history.map(r=>tableRow([displayDate(r.at),r.client||'Sin cuenta asignada',r.query,displaySearchSource(r.source),displayApiSlot(r.api_slot),r.api_attempts,r.result_count,r.error_code||r.status_code,r.duration_ms+' ms'])));if(!data.history.length)emptyTable('all-searches',9,'No hay búsquedas para estos filtros.');
 $('history-page').textContent='Página '+data.pagination.page+' de '+data.pagination.pages+' · '+data.pagination.total+' búsquedas';$('history-prev').disabled=searchHistoryPage<=1;$('history-next').disabled=searchHistoryPage>=data.pagination.pages;
 $('cache-summary').textContent=cache.summary.entries+' entradas · '+cache.summary.active+' vigentes · '+(cache.summary.bytes/1024).toFixed(1)+' KB de resultados · Vigencia configurada: '+Math.round(cache.ttlSeconds/60)+' min · Máximo '+cache.maximumEntries+' entradas. Las reutilizaciones pertenecen a la versión almacenada; el ahorro histórico se mantiene arriba.';
 $('cache-entries').replaceChildren(...cache.entries.map(r=>{const row=tableRow([r.query,displayApiSlot(r.api_slot),r.resultCount,r.hits,(r.bytes/1024).toFixed(1)+' KB',displayDate(r.expires),r.active?'Vigente':'Expirada']);const td=document.createElement('td'),button=document.createElement('button');button.type='button';button.textContent='Ver resultados';button.onclick=()=>openCachedResults(r.cache_key).catch(e=>toast(e.message));td.append(button);row.append(td);return row}));if(!cache.entries.length)emptyTable('cache-entries',8,'No hay entradas almacenadas para esta vista.');
 $('cache-page').textContent='Página '+cache.pagination.page+' de '+cache.pagination.pages;$('cache-prev').disabled=storedCachePage<=1;$('cache-next').disabled=storedCachePage>=cache.pagination.pages;
}
async function openCachedResults(key){const data=await adminRequest('search-cache/'+key);$('cache-detail-title').textContent=data.query;$('cache-detail-note').textContent=(data.active?'Vigente':'Expirada')+' · '+data.hits+' reutilizaciones · Vence '+displayDate(data.expires);$('cache-detail-items').replaceChildren(...data.items.map(item=>{const li=document.createElement('li'),title=document.createElement('strong'),channel=document.createElement('span');title.textContent=decodeTitle(item.title);channel.textContent=item.channel;li.append(title,channel);return li}));if(!data.items.length)$('cache-detail-items').textContent='Esta búsqueda no devolvió resultados.';$('cache-detail-dialog').showModal()}
$('close-cache-detail').onclick=()=>$('cache-detail-dialog').close();
$('history-filters').onsubmit=e=>{e.preventDefault();searchHistoryPage=1;storedCachePage=1;loadSearchInsights().catch(e=>toast(e.message))};
$('cache-state').onchange=()=>{storedCachePage=1;loadSearchInsights().catch(e=>toast(e.message))};
$('history-prev').onclick=()=>{searchHistoryPage--;loadSearchInsights().catch(e=>toast(e.message))};$('history-next').onclick=()=>{searchHistoryPage++;loadSearchInsights().catch(e=>toast(e.message))};
$('cache-prev').onclick=()=>{storedCachePage--;loadSearchInsights().catch(e=>toast(e.message))};$('cache-next').onclick=()=>{storedCachePage++;loadSearchInsights().catch(e=>toast(e.message))};


function formatDuration(value){const m=String(value).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);if(!m)return '';const sec=(+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0);return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}
async function loadPlaylists(){
 await loadAutomaticPlaylists();
 $('playlist-import').hidden=!manager;
 const p=await api('/playlists');savedLists=p.playlists;const select=$('saved-playlist-select'),value=select.value;select.replaceChildren(...savedLists.map(item=>{const o=document.createElement('option');o.value=item.id;o.textContent=item.name+' · '+item.tracks+' canciones';return o}));if(savedLists.some(l=>l.id===value))select.value=value;$('saved-playlists').hidden=!savedLists.length;$('saved-playlists-empty').hidden=!!savedLists.length;await loadSavedPlaylist(1);
}
async function importMore(button,id){button.disabled=true;try{const r=await accountRequest('playlists/'+id+'/continue',{});toast(r.imported+' canciones importadas');await loadPlaylists()}catch(e){toast(e.message)}finally{button.disabled=false}}
$('playlist-import').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const r=await accountRequest('playlists/import',{url:$('playlist-url').value,name:$('playlist-name').value});toast(r.imported+' canciones importadas');await loadPlaylists()}catch(e){toast(e.message)}finally{e.submitter.disabled=false}};
async function loadQuotaControls(){const [q,b]=await Promise.all([adminRequest('quota-alerts'),adminRequest('budgets')]);$('quota-note').textContent=q.notice+' Aviso al '+q.warningPercent+'%; crítico al '+q.criticalPercent+'%.';$('quota-alerts').replaceChildren(...(q.alerts.length?q.alerts:[{message:'Sin alertas de cuota observada.'}]).map(a=>{const p=document.createElement('p');p.textContent=a.message;p.className=a.level?'quota-alert '+a.level:'muted';return p}));if($('budget-clients').contains(document.activeElement))return;$('budget-clients').replaceChildren(...b.clients.map(c=>{const row=tableRow([c.name+' (@'+c.username+')',c.used]);const td=document.createElement('td'),input=document.createElement('input'),action=document.createElement('td'),button=document.createElement('button');input.type='number';input.min='0';input.max='100000';input.placeholder='Sin límite';input.value=c.dailyLimit??'';input.setAttribute('aria-label','Presupuesto de '+c.username);td.append(input);button.textContent='Guardar';button.onclick=async()=>{try{await adminRequest('users/'+c.id+'/search-budget',{limit:input.value===''?null:Number(input.value)});toast('Presupuesto guardado');await loadQuotaControls()}catch(e){toast(e.message)}};action.append(button);row.append(td,action);return row}));}

let roomTimeMode='duration';
function localDateTime(ms){const date=new Date(ms);return new Date(ms-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}
function roomSchedulePayload(){if(roomTimeMode==='date')return {expiresAt:new Date($('room-end').value).getTime()};return {durationMinutes:Number($('room-hours').value)*60+Number($('room-minutes').value)}}
function updateRoomSchedule(fromDate=false){roomTimeMode=fromDate?'date':'duration';const now=Date.now();let minutes,end;if(fromDate){end=new Date($('room-end').value).getTime();minutes=Math.ceil((end-now)/60000);if(Number.isFinite(minutes)&&minutes>0){$('room-hours').value=Math.floor(minutes/60);$('room-minutes').value=minutes%60}}else{minutes=Number($('room-hours').value)*60+Number($('room-minutes').value);end=now+minutes*60000;if(Number.isFinite(end))$('room-end').value=localDateTime(end)}const valid=Number.isFinite(end)&&minutes>=1&&minutes<=43200;$('room-end').setCustomValidity(valid?'':'El QR debe durar entre 1 minuto y 30 días.');$('room-time-preview').textContent=valid?'La sala no vence: queda activa hasta que la elimines. El QR de invitación dura '+Math.floor(minutes/60)+' h '+minutes%60+' min y vence el '+new Date(end).toLocaleString('es')+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+').':'Elige cuánto dura el QR: entre 1 minuto y 30 días.';}
$('room-hours').oninput=()=>updateRoomSchedule();$('room-minutes').oninput=()=>updateRoomSchedule();$('room-end').oninput=()=>updateRoomSchedule(true);updateRoomSchedule();

let menuSongId=null;
function songActions(song){const q=state?.queue||[],cur=state?.current,list=[];const pos=q.findIndex(s=>s.id===song.id),curPos=cur?q.findIndex(s=>s.id===cur.id):-1,isCurrent=song.id===cur?.id;
 if((manager||can('select'))&&!isCurrent)list.push('play');
 if((manager||can('reorder'))&&!isCurrent&&q.length>1){if(pos!==curPos+1)list.push('next');if(pos!==q.length-1)list.push('end')}
 if(manager||can('remove'))list.push('remove');return list}
let menuSong=null;
function openSongMenu(song){menuSong=song;const actions=songActions(song);for(const key of ['play','next','end','remove'])$('song-menu-'+key).hidden=!actions.includes(key);menuSongId=song.id;$('song-menu-title').textContent=song.title;$('song-menu-cover').src='https://i.ytimg.com/vi/'+song.video+'/mqdefault.jpg';$('song-menu-subtitle').textContent=song.current?'Ahora suena':song.fallback?'De una playlist guardada':'En tu lista de reproducción';$('song-menu').showModal()}
$('song-menu-close').onclick=()=>$('song-menu').close();
$('song-menu-play').onclick=()=>{$('song-menu').close();selectSong(menuSong)};
$('song-menu-next').onclick=()=>{const q=state?.queue||[],curPos=state?.current?q.findIndex(s=>s.id===state.current.id):-1,others=q.filter(s=>s.id!==menuSong.id);const after=curPos<0?others[0]:others[others.findIndex(s=>s.id===state.current.id)+1];$('song-menu').close();moveSong(menuSong.id,after?.id||null).then(()=>toast('Sonará después de la actual'))};
$('song-menu-end').onclick=()=>{$('song-menu').close();moveSong(menuSong.id,null).then(()=>toast('Movida al final de la lista'))};
$('song-menu-remove').onclick=async()=>{const button=$('song-menu-remove');button.disabled=true;try{await api('/remove-song',{songId:menuSongId});$('song-menu').close();await sync();toast('Canción quitada de la lista')}catch(e){toast(e.message)}finally{button.disabled=false}};

let autoLists=[];
async function loadAutomaticPlaylists(){const d=await api('/auto-playlists');autoLists=d.playlists;const select=$('auto-playlist-select'),value=select.value;select.replaceChildren(...autoLists.map(list=>{const o=document.createElement('option');o.value=list.id;o.textContent=list.name+' · '+list.items.length+' canciones';return o}));if(autoLists.some(l=>l.id===value))select.value=value;updatePlaylistTrigger('auto-playlist-select');showAutomaticPlaylist()}
function showAutomaticPlaylist(){updatePlaylistTrigger('auto-playlist-select');const list=autoLists.find(p=>p.id===$('auto-playlist-select').value);$('auto-playlist-items').replaceChildren(...(list?.items||[]).map(playlistTrackRow));$('auto-playlist-add').disabled=!list?.items.length;$('auto-playlist-note').textContent=list?.items.length?'Basada en los primeros resultados de tus búsquedas. Se actualiza automáticamente.':'Busca canciones para formar tus listas automáticas.'}
$('auto-playlist-select').onchange=showAutomaticPlaylist;$('auto-playlist-add').onclick=async()=>{const b=$('auto-playlist-add');b.disabled=true;try{const d=await api('/playlist-add',{playlistId:$('auto-playlist-select').value});await sync();toast(d.added+' canciones agregadas')}catch(e){toast(e.message)}finally{showAutomaticPlaylist()}};

let savedLists=[],savedPage=1;
function playlistTrackRow(item){const li=document.createElement('li'),button=document.createElement('button'),img=document.createElement('img'),text=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('small'),plus=document.createElement('span');button.type='button';button.className='song-row search-song playlist-track';img.src='https://i.ytimg.com/vi/'+item.video+'/mqdefault.jpg';img.alt='';text.className='queue-song-text';title.textContent=decodeTitle(item.title);const added=state?.queue?.some(song=>song.video===item.video);detail.textContent=item.playable===false?'No disponible':added?'En tu lista de reproducción':'Toca para agregar';text.append(title,detail);plus.className='queue-song-action';plus.textContent=added?'✓':'+';plus.setAttribute('aria-hidden','true');button.setAttribute('aria-label','Agregar '+title.textContent);button.disabled=item.playable===false||!!added;button.append(img,text,plus);button.onclick=async()=>{button.disabled=true;try{await api('/songs',{video:item.video,title:item.title});await sync();plus.textContent='✓';detail.textContent='En tu lista de reproducción';toast('Canción agregada a la lista en curso')}catch(e){button.disabled=false;toast(e.message)}};li.append(button);return li}
async function loadSavedPlaylist(page=1){updatePlaylistTrigger('saved-playlist-select');const id=$('saved-playlist-select').value;if(!id){$('saved-playlist-items').replaceChildren();return}const d=await api('/playlists?'+new URLSearchParams({playlistId:id,page}));savedPage=d.page;$('saved-playlist-items').replaceChildren(...d.items.map(playlistTrackRow));$('saved-playlist-page').textContent=d.page+' / '+d.pages;$('saved-playlist-prev').disabled=d.page<=1;$('saved-playlist-next').disabled=d.page>=d.pages;$('saved-playlist-add').disabled=!d.total;const list=savedLists.find(l=>l.id===id);$('saved-playlist-continue').hidden=!manager||!list||!!list.done;$('saved-playlist-continue').disabled=list?.pages>=20;}
$('saved-playlist-select').onchange=()=>loadSavedPlaylist().catch(e=>toast(e.message));$('saved-playlist-prev').onclick=()=>loadSavedPlaylist(savedPage-1).catch(e=>toast(e.message));$('saved-playlist-next').onclick=()=>loadSavedPlaylist(savedPage+1).catch(e=>toast(e.message));$('saved-playlist-continue').onclick=()=>importMore($('saved-playlist-continue'),$('saved-playlist-select').value);
$('saved-playlist-add').onclick=async()=>{const button=$('saved-playlist-add');button.disabled=true;try{const d=await api('/playlist-add',{playlistId:$('saved-playlist-select').value});await sync();await loadSavedPlaylist(savedPage);toast(d.added+' canciones agregadas'+(d.notAdded?' · '+d.notAdded+' sin cupo':''))}catch(e){toast(e.message)}finally{button.disabled=false}};

function showRoomView(view){for(const name of ['queue','results','playlists']){const active=name===view;$('view-'+name).hidden=!active;$('tab-'+name).setAttribute('aria-selected',String(active))}}
for(const name of ['queue','results','playlists'])$('tab-'+name).onclick=()=>{showRoomView(name);if(name==='results'&&document.body.classList.contains('shell')&&!$('search-results').children.length)$('query').focus()};
$('tab-more').onclick=openMoreMenu;$('more-close').onclick=()=>$('more-menu').close();
$('more-volume').onchange=e=>{$('volume').value=e.target.value;$('volume').dispatchEvent(new Event('change'))};
function openMoreMenu(){
 const items=[],add=(icon,label,run)=>items.push(el('button',{type:'button',onclick:()=>{$('more-menu').close();run()}},el('span',{'aria-hidden':'true'},icon),label));
 if(manager){if(!$('open-invite').hidden)add('▦','Invitar con QR',()=>$('open-invite').click());if(!$('open-settings').hidden)add('⚙','Configurar sala, TVs y tótems',()=>$('open-settings').click());for(const link of $('my-rooms').querySelectorAll('a'))if(link.getAttribute('aria-current')!=='page')add('♪','Ir a '+link.textContent,()=>{location.href=link.href});add('＋','Crear otra sala',()=>$('new-user-room').click());add('⎋','Cerrar sesión',()=>$('account-logout').click())}
 else{if(!$('install').hidden)add('↓','Instalar la app',()=>$('install').click());if(!$('leave-room').hidden)add('⎋','Salir de la sala',()=>$('leave-room').click())}
 $('more-options').replaceChildren(...items);
 const showVolume=!$('hostcontrols').hidden&&!$('volume').parentElement.hidden;$('more-volume-wrap').hidden=!showVolume;$('more-volume').value=$('volume').value;
 const status=manager?$('player-connection').textContent.trim():'';$('more-status').hidden=!status;$('more-status').textContent=status;
 $('more-menu').showModal()}
// Modo app: en el celular y en el tótem la cabecera, el buscador, el mini reproductor y la barra inferior quedan fijos.
// Celular en vertical (estrecho) o en horizontal (bajo y táctil): diseño de app con barra inferior.
const narrowScreen=matchMedia('(max-width:750px), (orientation:landscape) and (max-height:560px) and (pointer:coarse)'),shortLandscape=matchMedia('(orientation:landscape) and (max-height:560px)');
// El reproductor se mueve de verdad en el HTML (no con CSS order) para que el teclado y los lectores de pantalla sigan el orden visual.
function placePlayer(shell){const room=$('room'),player=room?.querySelector('.room-player'),workspace=room?.querySelector('.room-workspace');if(!player||!workspace)return;if(!shell){if(player.parentNode!==workspace||player.nextElementSibling)workspace.append(player)}else if(shortLandscape.matches){if(workspace.firstElementChild!==player)workspace.prepend(player)}else if(room.firstElementChild!==player)room.prepend(player)}
function updateShell(){const shell=!playerMode&&!adminMode&&(totemMode||narrowScreen.matches);document.body.classList.toggle('shell',shell);placePlayer(shell)}narrowScreen.addEventListener?.('change',updateShell);shortLandscape.addEventListener?.('change',updateShell);updateShell();
$('open-settings').onclick=()=>{if(!manager)return;$('settings-dialog').showModal();refreshRoomAdmin().catch(e=>toast(e.message))};$('close-settings').onclick=()=>$('settings-dialog').close();$('open-invite').onclick=()=>{if(!manager)return;prepareInvite();$('invite-dialog').showModal()};$('close-invite').onclick=()=>$('invite-dialog').close();

function updatePlaylistTrigger(id){const select=$(id),trigger=$(id+'-trigger');trigger.querySelector('span').textContent=select.selectedOptions[0]?.textContent||'Sin playlists disponibles';trigger.disabled=!select.options.length}
function openPlaylistPicker(id){const select=$(id);$('playlist-picker-title').textContent=id==='auto-playlist-select'?'Listas automáticas':'Playlists guardadas';$('playlist-picker-options').replaceChildren(...[...select.options].map(option=>{const b=document.createElement('button');b.type='button';b.className='playlist-picker-option';b.setAttribute('aria-pressed',String(option.selected));const name=document.createElement('span'),check=document.createElement('span');name.textContent=option.textContent;check.textContent=option.selected?'✓':'';check.setAttribute('aria-hidden','true');b.append(name,check);b.onclick=()=>{select.value=option.value;updatePlaylistTrigger(id);$('playlist-picker').close();if(id==='auto-playlist-select')showAutomaticPlaylist();else loadSavedPlaylist().catch(e=>toast(e.message))};return b}));$('playlist-picker').showModal()}
for(const id of ['auto-playlist-select','saved-playlist-select'])$(id+'-trigger').onclick=()=>openPlaylistPicker(id);
$('playlist-picker-close').onclick=()=>$('playlist-picker').close();// closedby="any" en el HTML ya cierra al tocar fuera; esto solo cubre navegadores sin soporte (Safari).
if(!('closedBy'in HTMLDialogElement.prototype))for(const id of ['song-menu','playlist-picker','more-menu'])$(id).addEventListener('click',e=>{if(e.target===$(id)){const r=$(id).getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$(id).close()}});

boot().catch(e=>toast(e.message));

window.addEventListener('pagehide',()=>{if(host&&roomId&&playerToken)fetch('/api/rooms/'+roomId+'/player-release',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-Player-Token':playerToken},body:'{}'}).catch(()=>{})});


