function photoOptions(e){
 return {placement:'above',size:'full',crop:false,anchor:0,...e.photoLayout}
}
function photoBreak(e){
 const p=photoOptions(e)
 if(!e.photo||p.placement!=='inline')return -1
 const end=e.text.indexOf('\n',Math.min(p.anchor,e.text.length))
 return end<0?e.text.length:end+1
}
function photoImage(parent,e){
 const img=el(parent,'img')
 const p=photoOptions(e)
 img.alt='Journal photo'
 img.className='journalPhoto '+p.placement+' '+p.size+(p.crop?' crop':'')
 img.src=e.photo
 return img
}
function photoMenu(e){
 frame('Photo')
 const p=photoOptions(e)
 function change(values){
  e.photoLayout={...p,...values}
  save();draw();photoMenu(e)
 }
 function options(title,values,key){
  const line=el(thread,'div')
  el(line,'time',title)
  for(const [text,value] of values){
   const b=btn(line,text,()=>change(key==='placement'&&value==='attached'&&p.placement!=='attached'?{placement:value,size:'small'}:{[key]:value}))
   b.setAttribute('aria-pressed',p[key]===value)
  }
 }
 options('Placement',[['In text','inline'],['Above text','above'],['Attached','attached']],'placement')
 if(p.placement==='inline'){
  const select=el(thread,'select');select.ariaLabel='After paragraph'
  let pos=0
  for(const [i,line] of e.text.split('\n').entries()){
   if(line.trim()||!e.text||pos===p.anchor){
    const option=el(select,'option','After '+(i+1)+' · '+(line.trim().slice(0,40)||'Blank line'))
    option.value=pos;option.selected=pos===p.anchor
   }
   pos+=line.length+1
  }
  select.onchange=()=>change({anchor:Number(select.value)})
 }
 options('Size',[['Small','small'],['Medium','medium'],['Full width','full']],'size')
 options('Frame',[['Fit',false],['Crop',true]],'crop')
 photoImage(thread,e)
 btn(thread,'Done',()=>{thread.close();photoButton.scrollIntoView({block:'nearest'})})
 btn(thread,'Remove photo',()=>{
  if(store&&e.photoId)store.remove('attachment',e.photoId,{confirm:true})
  delete e.photoId;delete e.photo;delete e.photoLayout
  thread.close();save();toolsFor(e);draw()
 })
}
function movePhoto(e,start,end,shift,text){
 if(!e.photoLayout)return
 let pos=e.photoLayout.anchor||0
 if(pos>=end)pos+=shift
 else if(pos>start)pos=start
 e.photoLayout.anchor=pos>0?text.lastIndexOf('\n',pos-1)+1:0
}

// Both hit areas use the same complete plain text. The photograph occupies
// visual space only, so selection, clipboard and fragment offsets stay in UTF-16.
const photoButton=$('#entryPhoto'),upperField=field,lowerField=field.cloneNode(false)
lowerField.hidden=true;lowerField.tabIndex=-1;lowerField.ariaLabel='Writing below photo'
const lowerInk=el($('#page'),'div')
lowerInk.id='lowerInk';lowerInk.setAttribute('aria-hidden','true')
let splitAt=-1,photoGap=0
photoButton.onclick=()=>photoMenu(data)
for(const area of [upperField,lowerField]){
 area.addEventListener('focus',()=>{field=area})
}
lowerField.onbeforeinput=upperField.onbeforeinput
lowerField.oninput=upperField.oninput
lowerField.onclick=upperField.onclick
lowerField.onselect=selected
lowerField.onkeyup=ev=>{if(ev.shiftKey)selected()}
lowerField.onpointerup=()=>requestAnimationFrame(selected)
function layoutPhoto(){
 const page=$('#page'),ink=$('#ink')
 const p=photoOptions(data)
 const other=field===upperField?lowerField:upperField
 if(other.value!==field.value)other.value=field.value
 other.style.height=field.style.height
 splitAt=photoBreak(data);photoGap=0
 photoButton.hidden=!data.photo
 const existing=photoButton.firstChild
 if(data.photo){
  const signature=JSON.stringify([p.placement,p.size,p.crop])
  if(!existing||existing.getAttribute('src')!==data.photo||photoButton.dataset.layout!==signature){
   photoButton.replaceChildren()
   photoButton.dataset.layout=signature
   const img=photoImage(photoButton,data)
   img.onload=()=>draw()
  }
 }else photoButton.replaceChildren()
 const inline=splitAt>=0&&splitAt<data.text.length
 if(!inline)photoButton.style.position='static'
 if(data.photo&&p.placement==='above'){
  if(photoButton.nextElementSibling!==page)page.before(photoButton)
 }else if(!inline&&photoButton.previousElementSibling!==page)page.after(photoButton)
 lowerInk.hidden=lowerField.hidden=!inline
 upperField.style.clipPath=ink.style.clipPath=''
 page.style.paddingBottom=''
 if(!inline){
  if(field===lowerField){
   const focused=document.activeElement===field
   upperField.setSelectionRange(field.selectionStart,field.selectionEnd)
   field=upperField
   if(focused)field.focus({preventScroll:true})
  }
  lowerField.remove()
  return
 }
 if(!lowerField.isConnected)upperField.after(lowerField)
 if(photoButton.parentNode!==page)page.append(photoButton)
 photoButton.style.position='absolute'
 const r=document.createRange()
 r.setStart(mirror.firstChild,splitAt);r.setEnd(mirror.firstChild,splitAt+1)
 const line=parseFloat(getComputedStyle(field).lineHeight)
 const top=Math.round((r.getBoundingClientRect().top-mirror.getBoundingClientRect().top)/line)*line
 photoButton.style.top=top+'px'
 photoGap=photoButton.offsetHeight
 page.style.paddingBottom=photoGap+'px'
 lowerInk.replaceChildren(...Array.from(ink.childNodes,n=>n.cloneNode(true)))
 upperField.style.clipPath=ink.style.clipPath='inset(0 0 calc(100% - '+top+'px) 0)'
 lowerField.style.clipPath=lowerInk.style.clipPath='inset('+top+'px 0 0)'
 lowerField.style.top=lowerInk.style.top=photoGap+'px'
}
function readingEntry(root,e){
 const pos=photoBreak(e),p=photoOptions(e)
 if(e.photo&&p.placement==='above')photoImage(root,e)
 if(pos>=0){
  renderText(el(root,'span'),e,0,pos)
  photoImage(root,e)
  renderText(el(root,'span'),e,pos,e.text.length)
 }else{
  renderText(el(root,'span'),e)
  if(e.photo&&p.placement==='attached')photoImage(root,e)
 }
}

function followCaret(){
 if(!photoGap||document.activeElement!==field||field.selectionStart!==field.selectionEnd)return
 const index=field.selectionStart,next=index<splitAt?upperField:lowerField
 if(next===field)return
 next.focus({preventScroll:true})
 next.setSelectionRange(index,index)
}
for(const area of [upperField,lowerField]){
 area.addEventListener('keyup',followCaret)
 area.addEventListener('input',event=>{if(!event.isComposing)followCaret()})
}
