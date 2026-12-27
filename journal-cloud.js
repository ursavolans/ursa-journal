// Device-only presentation. The editor and the sync projection own all entry content.
const cloudNames={mesh:'Mist',sky:'Sky',grove:'Grove',rain:'Rain',dawn:'Dawn',dusk:'Dusk',night:'Night',water:'Water',aurora:'Aurora',snow:'Snow'}
const cloudRows=new WeakMap()
const cloudMotion=matchMedia('(prefers-reduced-motion: reduce)')
let cloudTimer,cloudReveal
function skyFor(e){
 const value=db.skyMemory&&e&&db.skies?.[e.id]||db.sky
 return Object.hasOwn(cloudNames,value)?value:'mesh'
}
function rememberSky(){
 if(!db.cloud||!db.skyMemory||db.skies?.[data.id])return
 db.skies??={}
 db.skies[data.id]=skyFor(data)
 if(store)saveDisplay()
}
function paintSky(row,e){
 if(db.cloud&&db.skyMemory&&e)row.dataset.sky=skyFor(e)
 else delete row.dataset.sky
}
function resetCloud(){
 clearTimeout(cloudTimer)
 cloudReveal?.cancel()
 delete paper.dataset.light
 paper.classList.remove('settled','window-light')
 for(const icon of paper.querySelectorAll('.dock button:not(#new) svg'))icon.remove()
}
function applyCloud(){
 const light=skyFor(browse.hidden?data:null)
 const night=['night','dusk','aurora'].includes(light)
 paper.classList.toggle('dark',night)
 paper.classList.toggle('window-light',db.windowLight===true)
 paper.style.setProperty('--az',(db.azimuth??68)/100)
 const theme=$('#theme')
 theme.replaceChildren();theme.ariaLabel=theme.title=night?'Day':'Night'
 glyph(theme,night?'sun':'moon')
 for(const [id,shape] of Object.entries({sheet:'margin',journal:'book',desk:'keep',focus:'connections',menu:'filters'})){
  const b=$('#'+id)
  if(!b.querySelector('svg'))glyph(b,shape)
 }
 if(paper.dataset.light===light)return paintChrome()
 paper.dataset.light=light
 paintChrome()
 const air=$('.air'),img=$('.air img')
 if((light==='night'||light==='sky')&&!img.hasAttribute('src'))img.src=img.dataset.src
 clearTimeout(cloudTimer)
 cloudReveal?.cancel()
 paper.classList.remove('settled')
 if(!cloudMotion.matches){
  cloudReveal=air.animate([{opacity:.12},{opacity:1}],{duration:580,easing:'ease-out'})
  cloudTimer=setTimeout(()=>paper.classList.add('settled'),24000)
 }
}
cloudMotion.addEventListener('change',()=>{
 if(db.cloud){delete paper.dataset.light;applyCloud()}
})
// iOS paints the status bar area with theme-color. Use the colour each sky has at its top edge.
const cloudChrome={mesh:'#cddbf0',sky:'#d5dce8',grove:'#becba8',rain:'#a6bac6',dawn:'#8cbed6',dusk:'#1f2e51',night:'#546382',water:'#87c7cf',aurora:'#4b729a',snow:'#c5ccd9'}
function paintChrome(){
 const style=getComputedStyle(paper)
 let color=style.backgroundColor
 if(db.cloud&&paper.dataset.light)color=cloudChrome[paper.dataset.light]
 else if(color==='rgba(0, 0, 0, 0)')color=style.getPropertyValue('--bg').trim()||'#f3ebe0'
 document.documentElement.style.background=color
 paper.style.setProperty('--chrome',color)
 let meta=document.querySelector('meta[name=theme-color]')
 if(!meta){meta=document.createElement('meta');meta.name='theme-color';document.head.append(meta)}
 meta.content=color
}
function selectSky(name){
 if(db.skyMemory&&browse.hidden){
  db.skies??={}
  db.skies[data.id]=name
 }else db.sky=name
}
function toggleCloudNight(){
 selectSky(paper.classList.contains('dark')?'mesh':'night')
}
function cloudSettings(){
 const options=el(thread,'div')
 options.className='sky-options'
 function update(){
  appearance();saveDisplay()
  for(const b of options.children)b.setAttribute('aria-pressed',b.dataset.sky===paper.dataset.light)
 }
 for(const [key,name] of Object.entries(cloudNames)){
  const b=btn(options,name,()=>{selectSky(key);update()})
  b.dataset.sky=key
  b.setAttribute('aria-pressed',key===paper.dataset.light)
 }
 function toggle(name,checked,change){
  const label=el(thread,'label',name)
  label.className='sky-option'
  const input=el(label,'input')
  input.type='checkbox';input.checked=checked
  input.onchange=()=>{change(input.checked);update()}
 }
 toggle('Memory Sky · this device',!!db.skyMemory,v=>db.skyMemory=v)
 toggle('Window light',db.windowLight===true,v=>{db.windowLight=v;slider.disabled=!v})
 const slider=el(thread,'input')
 slider.type='range';slider.min=-100;slider.max=100;slider.value=db.azimuth??68
 slider.ariaLabel='Light direction';slider.disabled=db.windowLight!==true
 slider.oninput=()=>{db.azimuth=Number(slider.value);paper.style.setProperty('--az',db.azimuth/100)}
 slider.onchange=saveDisplay
}
function cloudMonth(input,open){
 const days=new Map()
 for(const e of entries){
  if(excluded.some(n=>n===dreamKey?e.dream:has(e,n)))continue
  if(!days.has(e.date))days.set(e.date,e)
 }
 const bar=el(thread,'div');bar.className='month-bar'
 const month=el(thread,'div');month.className='month'
 function render(){
  const date=new Date((input.value||today())+'T12:00')
  date.setDate(1)
  bar.replaceChildren();month.replaceChildren()
  function move(amount){
   date.setMonth(date.getMonth()+amount)
   input.value=date.toLocaleDateString('sv-SE')
   render()
  }
  btn(bar,'‹',()=>move(-1)).ariaLabel='Previous month'
  el(bar,'strong',date.toLocaleDateString('en-GB',{month:'long',year:'numeric'}))
  btn(bar,'›',()=>move(1)).ariaLabel='Next month'
  for(const day of ['Mo','Tu','We','Th','Fr','Sa','Su'])el(month,'small',day)
  for(let i=0;i<(date.getDay()+6)%7;i++)el(month,'span')
  const m=date.getMonth()
  while(date.getMonth()===m){
   const key=date.toLocaleDateString('sv-SE'),e=days.get(key)
   if(e){
    const b=btn(month,date.getDate(),()=>open(key))
    b.dataset.sky=skyFor(e);b.ariaLabel=key+' · '+cloudNames[b.dataset.sky]
   }else el(month,'span',date.getDate())
   date.setDate(date.getDate()+1)
  }
 }
 input.onchange=render
 render()
}
