{
const V=window.wallVoice(),list=document.getElementById('list');
const post=(p,b)=>fetch(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
const make=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls||'';e.textContent=text||'';return e};
const mark=k=>{for(const c of list.children){const on=c.dataset.v===k;c.classList.toggle('on',on);c.querySelector('.u').textContent=on?'In use':'Use'}};
post('/voices',{}).then(r=>r.json()).then(({now,all})=>{
 for(const [k,about] of Object.entries(all)){
  const card=make('div','v'),name=make('div'),row=make('div','b');card.dataset.v=k;
  name.append(make('b','',k[0].toUpperCase()+k.slice(1)),make('span','',about));row.append(make('button','p','Play'),make('button','u','Use'));card.append(name,row);list.append(card)}
 mark(now)});
document.addEventListener('click',async e=>{
 const b=e.target.closest('button'),c=e.target.closest('.v');if(!b||!c) return;
 if(b.className==='u'){if((await post('/voice',{v:c.dataset.v})).ok)mark(c.dataset.v);return}
 b.textContent='Playing';
 try{await V.speak('Done. Gym is at five, and your focus block now ends at four thirty. It is ten degrees tonight, with a bit of rain.',c.dataset.v);b.textContent='Play'}catch{b.textContent='Try again'}});
}
