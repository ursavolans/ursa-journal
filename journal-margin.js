// Staying with an entry on iPad and larger: later thoughts speak from the margin, and one entry leads to the next.
// innerWidth is current inside a resize event; a media query may still hold the previous answer.
let beside=false
// A size or width chosen under Aa always wins.
const textSize=()=>db.size||(innerWidth>=768?20:18)
const sheetWidth=()=>db.width||(innerWidth>=1000?1120:950)

const voices=el($('#page'),'div'),beyond=el($('#page'),'div')
voices.id='voices';beyond.id='beyond'
const turns=el(beyond,'nav');turns.id='turns';turns.ariaLabel='Neighbouring entries'
let turnsFor='',heard=null

const opening=e=>{
 const f=sentences(e)[0]
 return e.title||(f?e.text.slice(f.start,f.end)+(f.long?'…':''):e.photo?'Photograph':'Blank sheet')
}
const dated=date=>new Date(date+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'long',...(date.slice(0,4)===today().slice(0,4)?{}:{year:'numeric'})})
function voice(n,date,text,act){
 const b=btn(voices,'',act);b.className='voice'
 if(!beside)el(b,'q',clean(quote(data,n)))
 el(b,'span',text)
 el(b,'time',date)
 b.onpointerenter=b.onfocus=()=>previewNote(n)
 b.onpointerleave=b.onblur=()=>previewNote(active)
 return b
}
function drawMargin(){
 voices.replaceChildren()
 const page=$('#page')
 if(innerWidth<=650)return
 const top=mirror.getBoundingClientRect().top
 let bottom=0
 for(const n of [...data.notes].sort((a,b)=>a.start-b.start)){
  const line=rects(n.start,n.end)[0]
  if(!line)continue
  const said=[]
  const c=n.comments?.at(-1)
  if(c)said.push(voice(n,dated(c.date)+(n.comments.length>1?' · '+n.comments.length+' comments':''),c.text,()=>panel(data,n,'comment')))
  for(const id of n.links||[]){
   const dest=entries.find(e=>e.id===id)
   if(!dest)continue
   const b=voice(n,'Continues '+dated(dest.date),opening(dest),()=>turnTo(dest,dest.date<data.date?-1:1,locationNow()))
   b.classList.add('onward');said.push(b)
  }
  if(beside)for(const b of said){
   const y=Math.max(bottom,line.top-top)
   b.style.top=y+'px';bottom=y+b.offsetHeight+18
  }
 }
 page.style.setProperty('--margin-end',Math.max(parseFloat(page.style.minHeight)||0,bottom)+'px')
 drawTurns()
 page.style.setProperty('--voices',(beside?0:voices.offsetHeight)+'px')
 page.style.setProperty('--beyond',beyond.offsetHeight+'px')
 // The text comes first. Later thoughts follow once, when the entry opens.
 if(heard!==data&&!stillness.matches)[...voices.children].forEach((b,i)=>
  b.animate([{opacity:0,transform:beside?'translateX(-10px)':'translateY(8px)'},{opacity:1,transform:'none'}],{duration:480,delay:260+Math.min(i,6)*90,easing:settle,fill:'backwards'}))
 heard=data
}
// Neighbours follow the feed the entry was opened from. Excluded topics and dreams stay excluded.
function drawTurns(){
 const key=[data.id,data.date,data.time,entries.length,!!returnTo,period,query,selection,excluded].join('|')
 if(key===turnsFor)return
 turnsFor=key;turns.replaceChildren()
 if(!entries.includes(data))return
 const open=e=>returnTo?matches(e):!excluded.some(n=>n===dreamKey?e.dream:has(e,n))
 const when=e=>e.date+(e.time||'')
 const row=entries.filter(e=>e===data||open(e)).sort((a,b)=>when(a).localeCompare(when(b)))
 const at=row.indexOf(data)
 for(const [name,step] of [['Earlier',-1],['Later',1]]){
  const e=row[at+step]
  if(!e)continue
  const b=btn(turns,'',()=>turnTo(e,step,returnTo));b.className=name.toLowerCase()
  el(b,'time',name+' · '+dated(e.date));el(b,'span',opening(e))
 }
}
function turnTo(e,step,back){
 editor(e,back)
 if(!stillness.matches)$('main').animate([{opacity:0,transform:'translateX('+step*36+'px)'},{opacity:1,transform:'none'}],{duration:380,easing:settle})
}
let headed=roomy()
window.addEventListener('resize',()=>{
 $('#trace')?.remove();fitSheet()
 if(headed!==roomy()){headed=!headed;stamp()}
 if(browse.hidden)draw()
})
function fitSheet(){
 // Below this width the words would stand in a narrow column, so they follow the text instead.
 beside=Math.min(sheetWidth(),innerWidth*.9)>=960
 paper.classList.toggle('beside',beside)
 paper.style.setProperty('--reading-width',sheetWidth()+'px')
 $('main').style.maxWidth=sheetWidth()+'px'
 paper.style.setProperty('--size',textSize()+'px')
}
