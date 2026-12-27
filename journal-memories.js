// Overview: one phrase and one photograph stand for a month, and a day opens from there.
// Everything is readable at rest. Motion only shows where a memory comes from and where it goes.
const stillness=matchMedia('(prefers-reduced-motion: reduce)')
const settle='cubic-bezier(.2,.7,.2,1)'
let arriving=false,cameFrom=null,memoryItems=[]

function sentences(e){
 const all=[]
 for(const m of e.text.matchAll(/[^.!?…\n]+[.!?…]*[»”")]*/gu)){
  let start=m.index+m[0].length-m[0].trimStart().length,end=m.index+m[0].trimEnd().length
  if(end<=start)continue
  const long=end-start>150
  if(long)end=start+e.text.slice(start,start+140).replace(/\s+\S*$/u,'').length
  all.push({e,start,end,long,marked:e.notes.some(n=>n.start<end&&n.end>start)})
 }
 const full=all.filter(f=>f.end-f.start>11)
 return full.length?full:all
}
function scatter(text){
 let h=7
 for(const c of text)h=(h*31+c.codePointAt(0))>>>0
 return h
}
// The first choice is a marked phrase or an opening line. Shuffle then walks through every other
// sentence of the period, including the unmarked ones.
function phrases(group){
 const all=group.flatMap(sentences)
 const near=f=>{
  const at=f.e.tags.find(t=>t.name===selection[0])?.pos
  return at!==undefined&&f.end>at&&!f.e.text.slice(at,f.start).includes('\n')
 }
 const first=(selection.length&&all.find(near))||all.find(f=>f.marked)||all[0]
 return first?[first,...all.filter(f=>f!==first).sort((a,b)=>scatter(a.e.id+a.start)-scatter(b.e.id+b.start))]:[]
}
const longDay=e=>new Date(e.date+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'long'})

function fillPhrase(item){
 const f=item.phrases[shuffle%item.phrases.length]
 item.shown=f
 item.words.replaceChildren()
 renderText(item.words,f.e,f.start,f.end)
 if(f.long)item.words.append('…')
 if(item.when)item.when.textContent=longDay(f.e)
}
function fillPhoto(item){
 const e=item.photos[shuffle%item.photos.length]
 item.pictured=e
 item.image.src=e.photo
 item.window.ariaLabel='Photograph · '+longDay(e)
}
function memory(parent,group,dated,open){
 const item={phrases:phrases(group),photos:group.filter(e=>e.photo)}
 const body=el(parent,'div');body.className='recollection'
 if(item.photos.length){
  item.window=btn(body,'',()=>open(item.pictured,null,item.image));item.window.className='window-photo'
  item.image=el(item.window,'img');item.image.alt=''
  fillPhoto(item)
 }
 if(item.phrases.length){
  item.phrase=btn(body,'',()=>open(item.shown.e,item.shown,item.words));item.phrase.className='phrase'
  item.words=el(item.phrase,'span');item.words.className='words'
  if(dated)item.when=el(item.phrase,'time')
  fillPhrase(item)
 }
 item.body=body
 memoryItems.push(item)
}
function memories(rows,restore){
 browse.classList.add('memories')
 memoryItems=[]
 const near=period.length>4
 const open=(e,f,source)=>{
  const offset=scrollY,from=lift(source)
  editor(e,()=>{restore(offset);recognise(e,f)})
  if(f){
   const line=rects(f.start,f.end)[0]
   if(line)scrollBy(0,Math.max(0,line.top-innerHeight*.36))
  }
  land(from,f)
 }
 if(near){
  const head=el(browse,'div');head.className='closer'
  btn(head,'← '+(cameFrom?.period||'All years'),()=>{
   const back=cameFrom;cameFrom=null
   period=back?.period||'';feed(back?.offset||0)
   if(!stillness.matches)browse.animate([{opacity:.2},{opacity:1}],{duration:320,easing:'ease-out'})
  })
  const [from,to]=period.split('/')
  const day={day:'numeric',month:'long',year:'numeric'}
  const title=el(head,'h2',new Date((from+'-01').slice(0,10)+'T12:00').toLocaleDateString('en-GB',from.length===7?{month:'long',year:'numeric'}:day))
  if(to)title.append(' – '+new Date(to+'T12:00').toLocaleDateString('en-GB',day))
 }
 const groups=new Map()
 for(const e of rows){
  const key=e.date.slice(0,near?10:7)
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(e)
 }
 let year=''
 for(const [key,group] of groups){
  if(!near&&year!==key.slice(0,4)){
   year=key.slice(0,4)
   const mark=el(browse,'h2');mark.className='year';el(mark,'span',year)
  }
  const section=el(browse,'section');section.className='memory'
  const date=new Date((key+'-01').slice(0,10)+'T12:00')
  if(near){
   const label=el(section,'div');label.className='moment'
   el(label,'strong',date.toLocaleDateString('en-GB',{weekday:'long'}))
   el(label,'small',longDay(group[0]))
   const days=el(section,'div');days.className='days'
   for(const e of group)memory(days,[e],false,open)
  }else{
   const label=btn(section,'',()=>{
    const from=lift(name)
    cameFrom={period,offset:scrollY}
    period=key;arriving=true;feed()
    fly(from,$('.closer h2'))
   })
   label.className='moment'
   const name=el(label,'strong',date.toLocaleDateString('en-GB',{month:'long'}))
   el(label,'small',group.length+(group.length===1?' entry':' entries')+' ›')
   memory(section,group,true,open)
  }
 }
 const fresh=arriving
 arriving=false
 if(fresh)focusOnSight()
 drift()
}

// Arriving: once per memory, when it first enters the window. Words rise into place, a photograph opens.
function focusIn(node,delay=0,photo=false){
 node.animate(photo?[{clipPath:'inset(0 0 100% 0 round 14px)'},{clipPath:'inset(0 0 0 0 round 14px)'}]
  :[{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}],
  {duration:photo?720:460,delay,easing:settle,fill:'backwards'})
}
function sweep(node,delay){
 if(node?.querySelector('.gold,.blue,.under'))
  node.animate([{'--sweep':'0%'},{'--sweep':'100%'}],{duration:900,delay,easing:'ease-in-out',fill:'backwards'})
}
function focusOnSight(){
 if(stillness.matches||!window.IntersectionObserver)return
 let turn=0,last=0
 const seen=new IntersectionObserver(found=>{
  for(const {target,isIntersecting} of found)if(isIntersecting){
   seen.unobserve(target)
   if(performance.now()-last>200)turn=0
   last=performance.now()
   const wait=Math.min(turn++,5)*60
   if(target.matches('.window-photo'))focusIn(target,wait,true)
   else{focusIn(target,wait);sweep(target,wait+300)}
  }
 })
 for(const node of browse.querySelectorAll('.year span,.moment,.phrase,.window-photo'))seen.observe(node)
}

// A photograph sits a little deeper than the paper.
let drifting=0
function drift(){
 drifting=0
 if(!browse.classList.contains('memories')||browse.hidden||stillness.matches)return
 const middle=innerHeight/2
 const nodes=[...browse.querySelectorAll('.window-photo')].map(node=>[node,node.getBoundingClientRect()])
 for(const [node,r] of nodes){
  if(r.bottom<-80||r.top>innerHeight+80)continue
  node.style.setProperty('--depth',Math.max(-1,Math.min(1,(r.top+r.height/2-middle)/middle)).toFixed(3))
 }
}
window.addEventListener('scroll',()=>{drifting||=requestAnimationFrame(drift)},{passive:true})
window.addEventListener('resize',()=>{drifting||=requestAnimationFrame(drift)})

// Dates stay where they are. Only the thoughts beside them change.
function shuffleMemories(){
 shuffle++
 const mark=$('#browse .shuffle')
 if(!stillness.matches)mark?.firstElementChild?.animate([{transform:'none'},{transform:'rotate(180deg)'}],{duration:620,easing:settle})
 const seen=[],above=[],below=[]
 for(const item of memoryItems){
  const r=item.body.getBoundingClientRect()
  ;(r.bottom<0?above:r.top>innerHeight?below:seen).push(item)
 }
 const swap=item=>{
  if(item.phrases.length>1)fillPhrase(item)
  if(item.photos.length>1)fillPhoto(item)
 }
 const anchor=seen[0]?.body,top=anchor?.getBoundingClientRect().top
 for(const item of [...above,...below])swap(item)
 if(anchor)scrollBy(0,anchor.getBoundingClientRect().top-top)
 if(stillness.matches){seen.forEach(swap);return}
 const turn=shuffle
 seen.forEach((item,i)=>{
  const wait=i*50
  const words=item.phrases.length>1&&item.phrase,photo=item.photos.length>1&&item.window
  const parts=[words,photo].filter(Boolean)
  if(!parts.length)return
  const out=parts.map(node=>node.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-10px)'}],{duration:180,delay:wait,easing:'ease-in',fill:'forwards'}))
  Promise.all(out.map(a=>a.finished)).then(()=>{
   if(!item.body.isConnected){return}
   const before=item.body.offsetHeight
   if(turn===shuffle)swap(item)
   const after=item.body.offsetHeight
   out.forEach(a=>a.cancel())
   if(before!==after)item.body.animate([{height:before+'px'},{height:after+'px'}],{duration:460,easing:settle})
   if(words){focusIn(words);sweep(words,260)}
   if(photo)focusIn(photo,0,true)
  }).catch(()=>{})
 })
}

// The chosen words travel to their own line in the entry, so the eye never has to look for them.
function lift(node){
 const r=node.getBoundingClientRect()
 if(stillness.matches||!r.width)return null
 const style=getComputedStyle(node),copy=node.cloneNode(true)
 copy.className='traveller '+(node.tagName==='IMG'?'':copy.className)
 copy.removeAttribute('id');copy.setAttribute('aria-hidden','true')
 Object.assign(copy.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',
  font:style.font,letterSpacing:style.letterSpacing,color:style.color,transform:'none'})
 return {copy,r,size:parseFloat(style.fontSize)}
}
function fly(from,target,size,box=target?.getBoundingClientRect()){
 if(!from||!box?.width)return
 const {copy,r}=from
 paper.append(copy)
 const photo=copy.tagName==='IMG'
 const scale=photo?1:(size||parseFloat(getComputedStyle(target).fontSize))/from.size
 const move='translate('+(box.left-r.left)+'px,'+(box.top-r.top)+'px) scale('+scale+')'
 const end=photo?{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'}:{transform:move}
 const start=photo?{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'}:{transform:'none'}
 const flight=copy.animate([{...start,opacity:1},{opacity:1,offset:.7},{...end,opacity:0}],{duration:640,easing:'cubic-bezier(.45,.05,.2,1)'})
 flight.onfinish=flight.oncancel=()=>copy.remove()
 setTimeout(()=>copy.remove(),1000)
}
function land(from,f){
 if(from){
  $('main').animate([{opacity:0},{opacity:1}],{duration:480,delay:380,easing:'ease-out',fill:'backwards'})
  if(f){
   const line=rects(f.start,f.end)[0]
   fly(from,field,parseFloat(getComputedStyle(field).fontSize),line)
  }else fly(from,$('#entryPhoto img'))
 }
 if(f)trace(f)
}
// A passing light over the phrase, drawn beside the owner's marks and never saved.
function trace({start,end}){
 $('#trace')?.remove()
 const layer=el($('#page'),'div');layer.id='trace';layer.setAttribute('aria-hidden','true')
 const bounds=mirror.getBoundingClientRect()
 rects(start,end).forEach((line,i)=>{
  if(line.width<2)return
  const light=el(layer,'i')
  Object.assign(light.style,{left:line.left-bounds.left+'px',top:line.top-bounds.top+'px',width:line.width+'px',height:line.height+'px'})
  light.style.setProperty('--turn',i)
 })
 setTimeout(()=>layer.remove(),3600)
}
for(const area of [upperField,lowerField])area.addEventListener('input',()=>$('#trace')?.remove())
function recognise(e,f){
 const item=memoryItems.find(i=>f?i.shown?.e===e&&i.shown.start===f.start:i.pictured===e)
 const node=f?item?.phrase:item?.window
 node?.focus({preventScroll:true})
 if(node&&!stillness.matches)node.animate([{opacity:.25},{opacity:1}],{duration:420,easing:settle})
}
