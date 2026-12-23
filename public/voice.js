/* spoken replies: played as they arrive, so it starts in about half a second instead of after the whole sentence is made */
let ac=null;const actx=()=>ac=ac||new (window.AudioContext||window.webkitAudioContext)();
window.wallVoice=()=>{let live=new Set(),turn=0,rd=null;
 const hush=()=>{for(const s of live)try{s.stop()}catch{}live.clear();rd?.cancel().catch(()=>{});rd=null};
 return {hush,stop:async()=>{turn++;hush()},
 speak:async(text,v,first)=>{const me=++turn;hush();const c=actx(),run=c.resume().catch(()=>{});
  const r=await fetch('/say',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text,v})});
  if(!r.ok) throw {code:'say_'+((await r.json().catch(()=>({}))).code||r.status)}; if(me!==turn) return;
  await Promise.race([run,new Promise(d=>setTimeout(d,500))]);if(c.state!=='running') throw {code:'say_locked'};
  const R=rd=r.body.getReader(),k=48000/c.sampleRate;let odd=null,hold=[],n=0,at=0,pos=0,prev=0,end;
  const play=()=>{if(!n) return;const x=new Float32Array(n+1);x[0]=prev;let o=1;for(const h of hold){x.set(h,o);o+=h.length}hold=[];n=0;
   const len=Math.max(0,Math.ceil((x.length-1-pos)/k));if(!len) return;const y=c.createBuffer(1,len,c.sampleRate),d=y.getChannelData(0);let i=0,p=pos;for(;i<len;i++,p+=k){const a=Math.floor(p),f=p-a;d[i]=x[a]*(1-f)+(x[a+1]||0)*f}
   pos=p-(x.length-1);prev=x[x.length-1];
   const s=c.createBufferSource();s.buffer=y;s.connect(c.destination);if(!at)first?.();if(at<c.currentTime)at=c.currentTime+.06;s.start(at);at+=len/c.sampleRate;live.add(s);s.onended=()=>live.delete(s)};
  for(;;){const {done,value}=await R.read().catch(()=>({done:true}));if(me!==turn) return;if(done){play();break}
   let b=value;if(odd){b=new Uint8Array(value.length+1);b.set(odd);b.set(value,1);odd=null}if(b.length%2){odd=b.slice(-1);b=b.slice(0,-1)}
   const w=new DataView(b.buffer,b.byteOffset,b.length),f=new Float32Array(b.length/2);for(let i=0;i<f.length;i++)f[i]=w.getInt16(i*2,true)/32768;hold.push(f);n+=f.length;if(n>(at?4800:14400))play()}
  if(!at) throw {code:'say_empty'};await new Promise(d=>{end=setInterval(()=>{if(me!==turn||c.currentTime>=at){clearInterval(end);d()}},60)})}}};
