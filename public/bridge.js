/* Everything the screen needs from outside: the calendar, Claude, the voice and the mic, all through this site's own Worker.
   Opened straight from a folder there is no Worker, so this stays out of the way and app.js shows a made-up day. */
if(location.protocol!=='file:'){
const post=async(p,b,h)=>{let r;try{r=await fetch(p,{method:'POST',headers:{'content-type':h||'application/json'},body:h?b:JSON.stringify(b)})}catch{throw {code:'offline'}}
 if(r.status===204) return null; const j=await r.json().catch(()=>({}));
 if(j.code==='signed_out'){location.replace('/');throw j}
 if(j.code==='needs_reauth') again=true;
 if(!r.ok) throw {code:j.code||'http_'+r.status}; return j};
let again=false;
document.addEventListener('click',e=>{if(again&&e.target.closest('#talk')){e.stopPropagation();location.href='/auth/start?again=1'}},true);
const mcp={callTool:async(s,tool,input)=>({payload:await post('/cal',{tool,input})})};
const sample=(messages,o={})=>post('/claude',{messages,web:!!o.webSearch});
sample.json=async prompt=>{const {text}=await post('/claude',{prompt});return JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1))};
sample.limits=async()=>({webSearch:true});
const db={doc:k=>({set:v=>post('/health',{id:k.split('/')[1],...v})})};
const voice=window.wallVoice(),lag=window.lag={};
const tts={speak:async text=>{hey.mute=1/0;const t=Date.now();try{return await voice.speak(text,undefined,()=>{lag.voice=Date.now()-t;if(lag.quiet)lag.total=Date.now()-lag.quiet})}finally{hey.mute=Date.now()+500;lag.quiet=0}},
 stop:async()=>{voice.stop();hey.mute=Date.now()+300}};
window.backend={use:async n=>({mcp,sample,db,tts})[n]||null};

const wav=(chunks,rate)=>{let n=0;for(const c of chunks)n+=c.length;const all=new Float32Array(n);n=0;for(const c of chunks){all.set(c,n);n+=c.length}
 const k=rate/16000,len=Math.floor(all.length/k),b=new DataView(new ArrayBuffer(44+len*2)),s=(o,t)=>{for(let i=0;i<t.length;i++)b.setUint8(o+i,t.charCodeAt(i))};
 s(0,'RIFF');b.setUint32(4,36+len*2,true);s(8,'WAVEfmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);b.setUint32(24,16000,true);b.setUint32(28,32000,true);b.setUint16(32,2,true);b.setUint16(34,16,true);s(36,'data');b.setUint32(40,len*2,true);
 for(let i=0;i<len;i++){const a=Math.floor(i*k),z=Math.max(a+1,Math.floor((i+1)*k));let v=0;for(let j=a;j<z;j++)v+=all[j]||0;b.setInt16(44+i*2,Math.max(-1,Math.min(1,v/(z-a)))*32767,true)}
 return b.buffer};
/* ---- the ear: one microphone session, shared by "Hey Claude" and by talking, so the tablet asks once each time the page is opened ---- */
const store=(k,v)=>{try{return v===undefined?localStorage.getItem(k):localStorage.setItem(k,v)}catch{return null}};
const ear={stream:null,ring:[],subs:new Set(),used:false,opening:null,
 live(){return !!this.stream?.getAudioTracks().some(t=>t.readyState==='live')&&ac?.state==='running'},
 open(){return this.opening||(this.opening=this.start().finally(()=>{this.opening=null}))},
 async start(){
  if(this.live()) return; actx(); let wake=ac.resume().catch(()=>{});
  if(!this.stream?.getAudioTracks().some(t=>t.readyState==='live')){
   this.close();this.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});this.used=true;
   wake=ac.resume().catch(()=>{})}                                                          // once the microphone is on, sound is usually allowed without a tap
  await Promise.race([wake,new Promise(d=>setTimeout(d,1500))]);
  if(ac.state!=='running') throw {code:'needs_tap'};                                         // keep the microphone: asking again would bring the pop-up back
  if(this.node) return; const st=this.stream; this.src=ac.createMediaStreamSource(st);this.node=ac.createScriptProcessor(4096,1,1);
  this.node.onaudioprocess=e=>{const c=new Float32Array(e.inputBuffer.getChannelData(0));this.ring.push(c);if(this.ring.length*4096>ac.sampleRate*1.7)this.ring.shift();for(const f of [...this.subs])f(c)};
  this.src.connect(this.node);this.node.connect(ac.destination)},
 close(){try{if(this.node){this.node.onaudioprocess=null;this.node.disconnect()}this.src?.disconnect()}catch{}this.stream?.getTracks().forEach(t=>t.stop());this.stream=this.node=this.src=null;this.ring=[]}};

/* ---- "Hey Claude", worked out on the tablet itself. Room sound never leaves it; only what is said after the phrase goes to be written down ---- */
const HEARD=/^\W*(?:(?:hey|hay|hi|hey,|a|ok|okay|he|they)\W+)?(?:claude?s?|cloude?|clawed|clod|clyde|klaud|claw|quad|clot|claudia|clause)\b[\s,.!?-]*/i;
const hey=window.hey={on:store('hey-on')?store('hey-on')==='1':navigator.standalone===true,   /* on by itself on the wall screen, only by choice in a browser */
 state:'off',stats:{hits:0,sent:0,missed:0,peak:0,ms:0},M:null,hot:false,deaf:0,
 night(){const h=+new Intl.DateTimeFormat('en-CA',{timeZone:WALL.place.timezone,hourCycle:'h23',hour:'2-digit'}).format(Date.now());const {from,to}=WALL.night;return from>to?h>=from||h<to:h>=from&&h<to},
 want(){return this.on&&!document.hidden&&!this.night()},
 say(s){if(this.state!==s){this.state=s;window.onHey?.()}},
 async load(){
  if(this.M) return; const F={'ort.wasm':'4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d','mel.onnx':'ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f','emb.onnx':'70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f','hey.onnx':'fe44a8d9c90f55b15b833ed63b97c6be1567d7a77129dd4e0e5fa3f73b23a8b4'};
  const get=async n=>{const r=await fetch('/w/'+n);if(!r.ok) throw {code:'file_'+r.status};const b=await r.arrayBuffer(),h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');if(h!==F[n]) throw {code:'file_changed'};return b};
  const [w,m,e,k]=await Promise.all(Object.keys(F).map(get)), ort=await import('/w/ort.mjs');
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmBinary=w;ort.env.logLevel='error';
  const S=b=>ort.InferenceSession.create(new Uint8Array(b),{executionProviders:['wasm']});
  this.M={T:(d,s)=>new ort.Tensor('float32',d,s),mel:await S(m),emb:await S(e),key:await S(k)}},
 reset(){this.mel=new Float32Array(76*32).fill(1);this.em=new Float32Array(16*96);this.ctx=new Float32Array(1760);this.q=[];this.loud=0;this.floor=200;this.part=new Float32Array(1280);this.n=0;this.tail=new Float32Array(0);this.at=0},
 /* any rate down to 16 kHz, with a low-pass so high sounds don't fold back in */
 feed(c){
  const k=ac.sampleRate/16000,L=Math.ceil(12*k),fc=.45/k; if(!this.tab||this.k!==k){this.k=k;this.tab=new Float32Array(L*64+65);for(let i=0;i<this.tab.length;i++){const x=i/64,p=2*Math.PI*fc*x;this.tab[i]=(x?Math.sin(p)/(Math.PI*x):2*fc)*(x<L?.5+.5*Math.cos(Math.PI*x/L):0)}}
  const b=new Float32Array(this.tail.length+c.length);b.set(this.tail);b.set(c,this.tail.length);let t=this.at||L;
  for(;t+L<b.length;t+=k){let v=0;for(let j=Math.ceil(t-L);j<=t+L;j++)v+=(b[j]||0)*this.tab[Math.round(Math.abs(j-t)*64)];
   this.part[this.n++]=v*32767;if(this.n===1280){this.n=0;this.chunk(this.part.slice())}}
  const cut=Math.floor(t-L);this.tail=b.slice(cut);this.at=t-cut},
 chunk(p){let m=0;for(const v of p)m+=v*v;const r=Math.sqrt(m/1280);this.floor=r<this.floor?Math.max(20,r):Math.min(1500,this.floor*1.01);
  if(r>Math.max(60,this.floor*1.8))this.loud=30;else if(this.loud)this.loud--;            // a quiet room costs nothing: it only thinks for 2.4 s around a sound
  this.q.push(p);if(!this.loud)while(this.q.length>14)this.q.shift();else this.pump()},
 async pump(){
  if(this.running) return;this.running=true;const {T,mel,emb,key}=this.M;
  try{while(this.q.length&&this.loud){
   const t0=performance.now(),x=new Float32Array(1760);x.set(this.ctx.subarray(1280));x.set(this.q.shift(),480);this.ctx=x;
   const a=(await mel.run({[mel.inputNames[0]]:T(x,[1,1760])}))[mel.outputNames[0]].data;this.mel.copyWithin(0,a.length);for(let i=0,o=this.mel.length-a.length;i<a.length;i++)this.mel[o+i]=a[i]/10+2;
   const e=(await emb.run({[emb.inputNames[0]]:T(this.mel.slice(),[1,76,32,1])}))[emb.outputNames[0]].data;this.em.copyWithin(0,96);this.em.set(e,15*96);
   const s=(await key.run({[key.inputNames[0]]:T(this.em.slice(),[1,16,96])}))[key.outputNames[0]].data[0];
   const st=this.stats;st.ms=Math.round((st.ms*.95+(performance.now()-t0)*.05)*10)/10;st.peak=Math.max(st.peak,Math.round(s*100)/100);
   if(s>=.3&&Date.now()>this.deaf){this.deaf=Date.now()+2000;st.hits++;this.hot=true;const took=window.onWake?.();this.hot=false;if(took)this.reset()}}}
  catch(e){this.stats.err=String(e?.code||e?.name||'error');this.fail=(this.fail||0)+1;if(this.fail>5){this.stop();this.say('broken')}}finally{this.running=false}},
 sub(c){if(hey.busy||Date.now()<hey.mute){hey.stale=true;return}if(hey.stale){hey.stale=false;hey.reset()}hey.feed(c)},
 async tend(){                                                                             // called now and then, and whenever something changes
  if(!this.want()){if(this.state!=='off'||ear.stream){this.stop();this.say('off')}return}
  if(this.tending||(this.state==='on'&&ear.live())||this.state==='denied'||this.state==='broken') return;this.tending=true;
  try{if(this.state!=='on'&&this.state!=='tap')this.say('starting');await ear.open();if(!this.M)await this.load();if(!this.want()) return;this.reset();ear.subs.add(this.sub);this.say('on')}
  catch(e){this.stats.err=String(e?.code||e?.name||'error');this.say(e?.name==='NotAllowedError'?'denied':e?.code==='needs_tap'?'tap':'waiting')}
  finally{this.tending=false;if(!this.want())this.tend()}},
 stop(){ear.subs.delete(this.sub);if(!this.busy)ear.close()},
 turn(v){this.on=v;store('hey-on',v?'1':'0');this.fail=0;if(v&&(this.state==='denied'||this.state==='broken'))this.state='off';this.tend();window.onHey?.()}};
setInterval(()=>hey.tend(),15e3);document.addEventListener('visibilitychange',()=>hey.tend());
document.addEventListener('pointerup',()=>{if(hey.state==='tap'||hey.state==='waiting')hey.tend()},true);
addEventListener('load',()=>hey.tend());

/* Safari's own speech recognition aborted every time on the iPad this was built on, so this records and lets the Worker do the words. Same shape, so the screen can't tell. */
class Rec{
 start(){this.go()}
 stop(){this.finish?.()}
 abort(){this.dead=true;this.finish?.()}
 async go(){
  const called=this.called=hey.hot; hey.busy=true; let f=null; const off=()=>{if(f)ear.subs.delete(f);f=null;hey.busy=false;if(!hey.want())ear.close()};
  try{
   const over=new Promise(done=>{this.finish=done}), chunks=called?[...ear.ring]:[]; let spoke=0,early=null,last=0;
   await ear.open();
   if(!this.dead){
    let floor=.01; const t0=last=Date.now();
    f=d=>{const now=Date.now();chunks.push(d);
     let m=0;for(let i=0;i<d.length;i+=8)m+=d[i]*d[i];const r=Math.sqrt(m/(d.length/8));
     floor=r<floor?r:Math.min(.03,floor*1.012);                                                   // the room's own noise, so a fan doesn't keep it listening
     if(r>Math.max(.012,floor*2.5)&&!(called&&now-t0<250)){spoke++;last=now}
     if(spoke>1&&now-last>420&&early?.n!==spoke)early={n:spoke,p:post('/hear',wav(chunks,ac.sampleRate),'audio/wav')},early.p.catch(()=>{});      // a head start, thrown away if they carry on
     if(spoke>1?now-last>900:now-t0>(called?6000:7000))this.finish();if(now-t0>15000)this.finish()};
    ear.subs.add(f)}
   await over; const rate=ac.sampleRate; off();
   if(this.dead||spoke<2) return this.onend?.();
   const sub=document.getElementById('sub');if(sub)sub.textContent='One moment';
   const t1=Date.now();lag.quiet=last;let {text}=await (early?.n===spoke?early.p:post('/hear',wav(chunks,rate),'audio/wav')); text=text.trim();lag.hear=Date.now()-t1;
   if(called&&text){                                                                        // it must really have been "Hey Claude": anything else is dropped here and changes nothing
    if(!HEARD.test(text)){hey.stats.missed++;text=''}else{text=text.replace(HEARD,'').trim();hey.stats.sent++;if(text)text=text[0].toUpperCase()+text.slice(1)}}
   if(!this.dead&&text)this.onresult?.({results:[[{transcript:text}]]});
  }catch(e){off();this.onerror?.({error:e?.name==='NotAllowedError'?'not-allowed':String(e?.code||e?.name||'error')})}
  this.onend?.()}
}
/* pick up a new version by itself, but only while nobody is using the screen */
let ver='',touched=0;addEventListener('pointerdown',()=>{touched=Date.now()},true);
setInterval(async()=>{try{const {v}=await post('/v',{});if(!ver)ver=v;else if(v!==ver&&Date.now()-touched>12e4&&(!ear.used||hey.night())&&document.getElementById('claude').dataset.s==='idle')location.reload()}catch{}},3e5);
post('/v',{}).then(j=>{ver=j.v}).catch(()=>{});
window.SpeechRecognition=window.webkitSpeechRecognition=Rec;
}
