let period='',query='',excluded=[...db.defaults],shuffle=0
const dreamKey='\0dream'
function glyph(button,shape){
 const paths={
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  moon:'M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
  title:'M4 6V4h16v2M12 4v16m-4 0h8',
  keep:'M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17 6 21Z',
  photo:'M3 5Q3 4 5 4H19Q21 4 21 6V18Q21 20 19 20H5Q3 20 3 18ZM3 17l5-5 3 3 5-6 5 6M10 8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0',
  collect:'M3 6h7l2 2h9v12H3Z',
  connections:'M12 2C11 9 9 11 2 12C9 13 11 15 12 22C13 15 15 13 22 12C15 11 13 9 12 2Z',
  remove:'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
  plus:'M4 12h16M12 4v16',
  down:'M6 9l6 6 6-6',
  book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  topics:'M3 4h9l9 9-8 8-10-10ZM8 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  margin:'M4 20l4-1L21 6l-3-3L5 16Zm11-14 3 3M12 20h9',
  calendar:'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  filters:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  appearance:'M16 4a9 9 0 1 0 4 12A9 9 0 0 1 16 4ZM19 4v6m-3-3h6',
  shuffle:'M3 7h3c5 0 6 10 11 10h4M3 17h3c2 0 3.300-1.600 4.500-3.500M13 9c1-1.200 2.300-2 4-2h4M18 4l3 3-3 3M18 14l3 3-3 3',
  check:'M5 12l5 5 10-11',
  more:'M5 12h.01M12 12h.01M19 12h.01'
 }
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true')
 const path=document.createElementNS(svg.namespaceURI,'path')
 path.setAttribute('d',paths[shape]);svg.append(path);button.prepend(svg)
}

function dayFeed(date){
 selection=[];origin=null;query='';overview=false;period=date;feed()
}
function styled(){return db.cloud||db.frost}
// Room for the date as a headline. Matches the media query in journal-devices.css.
function roomy(){return innerWidth>650&&innerHeight>520}
let shownDay
function stamp(){
 if(db.cloud)applyCloud()
 upperField.placeholder=$('#sources').childElementCount?'Continue your thought here…':styled()?'Start writing…':''
 if(!styled()){
  $('main h1').textContent=new Date(data.date+'T12:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
  el($('main h1'),'span',data.time||'')
  return
 }
 const sheet=browse.hidden
 const day=sheet?data.date:/^\d{4}-\d{2}-\d{2}$/.test(period)?period:today()
 const date=new Date(day+'T12:00')
 const label=date.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
 const dateButton=$('#date'),headline=db.cloud||roomy()
 dateButton.textContent=headline?date.toLocaleDateString('en-GB',{day:'numeric',month:'long'}):label
 if(headline){
  const line=el(dateButton,'small')
  el(line,'span',date.toLocaleDateString('en-GB',{weekday:'long'}))
  el(line,'i',' · ')
  el(line,'span',date.getFullYear()+(sheet&&data.time?' · '+data.time:''))
 }
 dateButton.onclick=()=>calendar(day,true)
 dateButton.ariaLabel='Calendar · '+label
 glyph(dateButton,'down')
 const week=$('#week'),dates=new Set(entries.filter(e=>!excluded.some(n=>n===dreamKey?e.dream:has(e,n))).map(e=>e.date))
 // The week from Monday, or the days on both sides of the date itself.
 const around=roomy()&&db.header==='days'
 paper.classList.toggle('head-week',db.header==='week')
 paper.classList.toggle('head-days',db.header==='days')
 week.replaceChildren()
 date.setDate(date.getDate()-(around?3:(date.getDay()+6)%7))
 for(let i=0;i<7;i++){
  const value=date.toLocaleDateString('sv-SE')
  if(around&&value===day){date.setDate(date.getDate()+1);continue}
  const b=btn(week,around?date.getDate():'MTWTFSS'[i],()=>dayFeed(value))
  if(around)el(b,'small',date.toLocaleDateString('en-GB',{weekday:'short'}))
  else el(b,'span',date.getDate())
  b.classList.toggle('recorded',dates.has(value))
  b.ariaLabel=date.toLocaleDateString('en-GB',{dateStyle:'full'})+(dates.has(value)?', with entries':'')
  if(value===day)b.setAttribute('aria-current','date')
  date.setDate(date.getDate()+1)
 }
 if(around&&shownDay&&shownDay!==day&&!stillness.matches)
  week.animate([{opacity:0,transform:`translateX(${shownDay<day?28:-28}px)`},{opacity:1,transform:'none'}],{duration:460,easing:settle})
 shownDay=day
 $('#sheet').setAttribute('aria-pressed',sheet)
 $('#journal').setAttribute('aria-pressed',!sheet)
 $('#focus').hidden=!sheet
 $('#menu').hidden=sheet
 const heading=$('#entryHeading')
 heading.textContent=data.title||''
 if(data.time&&!headline)el(heading,'time',data.time)
}
function appearance(){
 const frost=!!styled(),night=frost?db.frostNight:db.dark
 paper.classList.toggle('frosted',frost)
 paper.classList.toggle('cloud',!!db.cloud)
 if(!db.cloud)resetCloud()
 paper.classList.toggle('dark',!!night)
 paper.classList.toggle('plain',!db.cloud&&!!(frost?db.frostPlain:db.plain))
 const theme=$('#theme'),write=$('#new'),focus=$('#focus')
 theme.replaceChildren();theme.ariaLabel=theme.title=night?'Day':'Night'
 write.replaceChildren()
 // The live journal retains the original cache key, even though its entries are personal.
 const examples=demo&&location.protocol!=='https:'
 $('#basic small').textContent=examples?'Examples':'Journal'
 $('.mast .brand').textContent=examples?'Examples':'Ursa Journal'
 if(frost){
  $('.utilities').append($('#sync'),theme,$('#settings'))
  $('.dock div').append($('#sheet'),$('#journal'),$('#desk'),focus,$('#menu'),write)
  glyph(theme,night?'sun':'moon');glyph(write,'plus')
 }else{
  $('#basic .brand').append($('#sync'))
  $('#basic .buttons').append($('#sheet'),$('#journal'),write,$('#desk'),theme,$('#settings'))
  $('#guide').append(focus);focus.hidden=false;$('#menu').hidden=true
  $('#sheet').removeAttribute('aria-pressed');$('#journal').removeAttribute('aria-pressed')
  theme.textContent=night?'☼ Day':'☾ Night';write.textContent='＋ Write'
 }
 fitSheet()
 arrangeFeed()
 stamp();toolsFor(data)
 for(const row of browse.querySelectorAll('.entry'))paintSky(row,cloudRows.get(row))
 draw()
 paintChrome()
 loadProse()
}
// A face loads only once its script appears on the page. Ask for Latin and Cyrillic up front,
// so marks are never left where a fallback face put them.
function loadProse(){
 const {fontFamily}=getComputedStyle(field)
 const faces=innerWidth>650?[fontFamily,'Pen']:[fontFamily]
 Promise.all(faces.flatMap(face=>['a','Я'].map(text=>document.fonts.load('18px '+face,text)))).then(draw,draw)
}
// The panel stays open so that choices can be compared on the page behind it.
function appearanceChanged(){
 const {top}=thread.style,offset=thread.scrollTop
 const at=[...thread.querySelectorAll('button')].indexOf(document.activeElement)
 appearance();saveDisplay();$('#settings').onclick()
 thread.style.top=top;thread.scrollTop=offset
 thread.querySelectorAll('button')[at]?.focus({preventScroll:true})
}
$('#settings').onclick=()=>{
 frame('Appearance');thread.className='appearance'
 function setting(title){
  const line=el(thread,'p')
  el(line,'span',title+' ')
  return line
 }
 const themes=setting('Theme')
 for(const [name,value] of [['Basic','basic'],['Frosted Light','frost'],['Cloud','cloud']]){
  const b=btn(themes,name,()=>{
   db.cloud=value==='cloud';db.frost=value==='frost';db.frostNight??=true;appearanceChanged()
  })
  b.setAttribute('aria-pressed',(db.cloud?'cloud':db.frost?'frost':'basic')===value)
 }
 if(styled()&&roomy()){
  const line=setting('Header')
  for(const [name,value] of [['Date','date'],['Week','week'],['Days','days']])
   btn(line,name,()=>{db.header=value;appearanceChanged()}).setAttribute('aria-pressed',(db.header??'date')===value)
 }
 for(const [key,title,values] of [['width','Width',[760,950,1120]],['size','Text',[16,18,20,22]],[styled()?'frostPlain':'plain','Background',[false,true]]]){
 if(db.cloud&&title==='Background'){cloudSettings();continue}
 const line=setting(title)
 for(const v of values){
  const button=btn(line,key.toLowerCase().endsWith('plain')?(v?'Plain':styled()?'Lake':'Paper'):v,()=>{db[key]=v;appearanceChanged()})
  button.setAttribute('aria-pressed',(db[key]??{width:sheetWidth(),size:textSize(),plain:false,frostPlain:false}[key])===v)
 }
 }
 if(!store)btn(thread,demo?'Personal journal':'Try examples',()=>{if($('#warning').hidden||confirm('Unsaved changes will be lost. Leave?'))location.search=demo?'':'demo'})
}
$('#warning').onclick=()=>{
 frame('Unsaved · Copy before closing')
 const area=el(thread,'textarea');area.value=store?.unsavedText()||JSON.stringify(db,null,2);area.select()
 btn(thread,'Copy all',()=>{area.select();document.execCommand('copy')})
}
function renderText(root,e,from=0,to=e.text.length){
 root.replaceChildren()
 const offsets=[...new Set([from,to,...e.notes.flatMap(n=>[n.start,n.end])])].filter(x=>x>=from&&x<=to).sort((a,b)=>a-b)
 offsets.slice(1).forEach((end,i)=>{
 const start=offsets[i],span=el(root,'span',e.text.slice(start,end))
 for(const n of e.notes.filter(n=>n.start<=start&&n.end>=end)){
 if(n.bold)span.style.textShadow='0.6px 0 currentColor,-0.4px 0 currentColor'
 if(n.italic)span.style.fontStyle='italic'
 if(n.url){span.style.color='var(--accent)';span.style.textDecoration='underline'}
 if(root.id!=='ink')span.className=styleOf(n)
 }
 })
}
function external(root,url){
 const a=el(root,'a',url);a.href=url;a.target='_blank';a.rel='noopener noreferrer'
}
function label(e){return e.date+' · '+(e.title||e.text.slice(0,55)||'Blank sheet')}
const photoState=new WeakMap()
async function attachPhoto(e,file){
 if(photoState.get(e)==='Loading photo…')return
 function status(message){
  photoState.set(e,message)
  if(data===e)$('#photoStatus').textContent=message
 }
 status('Loading photo…')
 const url=URL.createObjectURL(file)
 let image
 try{
  try{
   image=await new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img);img.onerror=reject;img.src=url
   })
  }catch{
   image=await createImageBitmap(file)
  }
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,1200/Math.max(image.width,image.height))
  canvas.width=Math.max(1,Math.round(image.width*scale))
  canvas.height=Math.max(1,Math.round(image.height*scale))
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  if(store){
   if(store.status().state==='offline')throw Error('offline')
   if(!entries.includes(e)){entries.unshift(e);e.time=new Date().toTimeString().slice(0,5);e.date=today()}
   save()
   // A previous keystroke may have queued the entry before this call to save.
   if(store.get('entry',e.id)?.pending)await new Promise((resolve,reject)=>{
    const stop=store.on('status',s=>{
     const row=store.get('entry',e.id)
     if(row?.pending&&s.state==='saving')return
     stop()
     if(!row||row.pending||row.held)reject(Error('Entry not saved'))
     else resolve()
    })
   })
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85))
   const previous=e.photoId
   const photo=await store.uploadPhoto(blob,{entryId:e.id,width:canvas.width,height:canvas.height})
   e.photoId=photo.id;e.photo=store.photoUrl(photo.id)
   if(previous)store.remove('attachment',previous,{confirm:true})
   status('')
   if(data===e){stamp();toolsFor(e);draw()}
   return
  }
  const src=canvas.toDataURL('image/jpeg',.78)
  if(!src.startsWith('data:image/'))throw Error()
  e.photo=src
  if(!entries.includes(e)){entries.unshift(e);e.time=new Date().toTimeString().slice(0,5);e.date=today()}
  save()
  status($('#warning').hidden?'':'Photo visible only in this session. Copy your journal before closing.')
  if(data===e){stamp();toolsFor(e);draw()}
  else if(!browse.hidden)refresh?.()
 }catch{
  status(store?'Photo not uploaded. Check your connection and try a JPEG or PNG.':'Could not open '+file.name+'. Try a JPEG or PNG saved on this device.')
 }finally{
  image?.close?.();URL.revokeObjectURL(url)
 }
}
function toolsFor(e){
 const root=$('#tools');root.replaceChildren()
 function tool(name,shape,fn,on){
  if(!styled())return btn(root,shape==='title'?e.title||name:(on?'✓ ':'')+name,fn)
  const b=btn(root,name,fn)
  glyph(b,shape);b.ariaLabel=b.title=name
  if(on!==undefined)b.setAttribute('aria-pressed',!!on)
  return b
 }
 tool('Dream','moon',()=>{e.dream=!e.dream;save();toolsFor(e)},!!e.dream)
 const picker=el(root,'label',e.photo?'Replace photo':'Photo')
 picker.className='photoPicker';picker.title=picker.textContent;if(styled())glyph(picker,'photo')
 const file=el(picker,'input')
 file.type='file';file.accept='image/*'
 file.onchange=()=>{if(file.files.length)attachPhoto(e,file.files[0]);file.value=''}
 if(entries.includes(e)){
 tool('Connections','connections',()=>sky([e,...neighbors(e)],locationNow())).classList.add('roomy')
 }
 const more=tool('More','more',()=>moreFor(e));more.classList.add('more');more.setAttribute('aria-haspopup','dialog')
 const status=el(root,'span',photoState.get(e)||'')
 status.id='photoStatus';status.setAttribute('role','status')
 for(const n of e.notes)if(n.url)external(el(root,'div'),n.url)
}
// The sheet shows what catches a moment. Everything done to an entry afterwards waits here, with its name.
function moreFor(e){
 frame('Entry');thread.className='menu'
 function item(name,shape,fn,on){
  const b=btn(thread,name,()=>{thread.close();fn()});glyph(b,shape)
  if(on!==undefined)b.setAttribute('aria-pressed',on)
  if(on)glyph(el(b,'span'),'check')
  return b
 }
 item(e.title?'Edit title':'Add title','title',()=>{const t=prompt('Title',e.title||'');if(t!==null){e.title=t.trim();save();toolsFor(e);stamp()}})
 item('Keep open','keep',()=>{e.keep=!e.keep;save();toolsFor(e)},!!e.keep)
 if(!entries.includes(e))return
 item('Collect','collect',()=>collect(e))
 item('Connections','connections',()=>sky([e,...neighbors(e)],locationNow()))
 item('Delete','remove',()=>confirmDelete(e)).classList.add('delete')
}
function confirmDelete(e){
 frame('Delete entry')
 el(thread,'p',label(e))
 const details=[]
 const comments=e.notes.reduce((sum,n)=>sum+(n.comments?.length||0),0)
 const links=e.notes.reduce((sum,n)=>sum+(n.links?.length||0),0)+entries.reduce((sum,x)=>sum+(x===e?0:x.notes.filter(n=>n.links?.includes(e.id)).length),0)
 if(e.notes.length)details.push(e.notes.length+' mark'+(e.notes.length===1?'':'s'))
 if(comments)details.push(comments+' comment'+(comments===1?'':'s'))
 if(links)details.push(links+' link'+(links===1?'':'s'))
 if(e.photo)details.push('photo')
 if(details.length)el(thread,'small','Also removes: '+details.join(', ')+'.')
 btn(thread,'Delete entry',()=>{thread.close();deleteEntry(e)})
 btn(thread,'Cancel',()=>thread.close())
}
function deleteEntry(e){
 const i=entries.indexOf(e)
 if(i>=0)entries.splice(i,1)
 for(const c of db.collections)c.items=c.items.filter(item=>item.entry!==e.id)
 for(const other of entries)for(const n of other.notes){
  if(n.links)n.links=n.links.filter(id=>id!==e.id)
  if(n.continued)n.continued=n.continued.filter(id=>id!==e.id)
 }
 if(store)deleteStoredEntry(e)
 else save()
 if(writing===e)writing=entry('',today())
 if(data===e){data=writing;feed()}
}
$('#desk').onclick=()=>{
 frame('Keep open')
 for(const e of new Set([writing,...entries.filter(e=>e.keep)]))btn(thread,label(e),()=>{writing=e;jump(e)}).className='link'
}
function sections(){
 return [
  ['Journal','book',()=>feed()],
  ['Topics','topics',()=>catalog()],
  ['Marginalia','margin',()=>margins()],
  ['Collections','collect',()=>collections()]
 ]
}
$('#menu').onclick=()=>{
 const restore=locationNow(),offset=scrollY
 const back=()=>{restore?.();scrollTo(0,offset)}
 frame('Menu');thread.className='menu'
 const destinations=[...sections(),
  ['Calendar','calendar',()=>calendar(today())],
  ['Connections','connections',()=>sky(entries.filter(matches),back)],
  ['Appearance','appearance',()=>$('#settings').click()]
 ]
 for(const [name,shape,open] of destinations){
  const b=btn(thread,name,()=>{thread.close();open()})
  glyph(b,shape)
  if(name===browse.dataset.view){
   b.setAttribute('aria-current','page')
   const tick=el(b,'span');glyph(tick,'check')
  }
 }
}
function library(){
 const bar=el(browse,'div');bar.className='library'
 for(const [name,,open] of sections()){
  const b=btn(bar,name,open)
  if(name===browse.dataset.view)b.setAttribute('aria-current','page')
 }
 if(selection.length||period||query||excluded.length){
  const reset=btn(bar,'Clear filters ×',()=>{selection=[];period=query='';excluded=[];origin=null;feed()})
  reset.className='reset'
  const summary=[period,excluded.length?'Excluding '+excluded.length:''].filter(Boolean).join(' · ')
  if(summary)el(bar,'span',summary)
 }
}
function matches(e){
 const [from,to]=period.split('/')
 return (to?e.date>=from&&e.date<=to:e.date.startsWith(from))&&selection.every(n=>has(e,n))&&
 !excluded.some(n=>n===dreamKey?e.dream:has(e,n))&&
 norm([e.text,e.title,...names([e]),...e.notes.flatMap(n=>n.comments?.map(c=>c.text)||[])].join(' ')).includes(norm(query))
}
// Preserve the current search and filters when switching themes in the reading view.
function arrangeFeed(){
 const q=$('#browse input[type=search]')
 if(!q)return
 q.placeholder='Search journal'
 const topics=$('#browse .topics'),title=$('#browse h1'),bar=$('#browse .library')
 // Basic opens with its sections as the heading; a topic's own name follows them.
 if(styled())title.after(bar)
 else title.before(bar)
 const shuffleButton=$('#browse .shuffle')
 if(topics)$('#filters').append(topics)
 if(shuffleButton)$('#browse .modes small').before(shuffleButton)
}
function controls(rows){
 const form=el(browse,'form'),search=el(form,'div'),q=el(search,'input')
 search.className='search'
 q.type='search';q.ariaLabel='Search entries, topics and comments';q.value=query
 form.onsubmit=ev=>{ev.preventDefault();query=q.value;feed()}
 const submit=el(search,'button');el(submit,'span','Search');glyph(submit,'search');submit.ariaLabel='Search'
 const filter=btn(form,'Filters',()=>filter.setAttribute('aria-expanded',filter.getAttribute('aria-expanded')!=='true'))
 filter.setAttribute('aria-expanded','false');filter.setAttribute('aria-controls','filters');glyph(filter,'filters')
 const panel=el(form,'div');panel.id='filters'
 const p=el(panel,'select');p.ariaLabel='Period'
 el(p,'option','All').value=''
 for(const v of new Set([period,...entries.flatMap(e=>[e.date.slice(0,4),e.date.slice(0,7)])]))if(v)el(p,'option',v).value=v
 p.value=period;p.onchange=()=>{period=p.value;feed()}
 btn(panel,'Calendar',()=>calendar(today()))
 btn(panel,'All except'+(excluded.length?' · '+excluded.length:''),()=>{
 frame('All except')
 for(const n of [dreamKey,...names()]){
 const b=btn(thread,n===dreamKey?'Dream · type':n,()=>{
 excluded=excluded.includes(n)?excluded.filter(x=>x!==n):[...excluded,n];b.setAttribute('aria-pressed',excluded.includes(n));feed()
 });b.setAttribute('aria-pressed',excluded.includes(n))
 }
 el(thread,'hr')
 btn(thread,'Set as default',()=>{db.defaults=[...excluded];save();thread.close()})
 btn(thread,'Show all',()=>{excluded=[];thread.close();feed()})
 btn(thread,'Restore default',()=>{excluded=[...db.defaults];thread.close();feed()})
 })
 btn(panel,'✧ Connections',()=>sky(rows,locationNow())).className='connections'
 if(overview){const b=btn(form,'Shuffle',shuffleMemories);b.className='shuffle';glyph(b,'shuffle')}
}
function collected(n){return n.id&&db.collections.some(c=>c.items.some(i=>i.note===n.id))}
function collect(e,n){
 frame('Add to collection')
 function add(c){
 if(n)n.id??=uid()
 if(!c.items.some(i=>i.entry===e.id&&i.note===n?.id))c.items.push({entry:e.id,note:n?.id})
 thread.close()
 if(n)commit(e,n);else save()
 }
 for(const c of db.collections)btn(thread,c.name,()=>add(c))
 btn(thread,'＋ Collection',()=>{
 const name=clean(prompt('Collection name')||'');if(!name)return
 let c=db.collections.find(c=>norm(c.name)===norm(name))
 if(!c){c={name,items:[]};db.collections.push(c)}
 add(c)
 })
}
function collections(c,top=0){
 page('Collections');library();el(browse,'h1',c?.name||'Collections').classList.toggle('section',!c)
 refresh=()=>collections(c,top)
 browse.onpointerdown=browse.onkeydown=()=>{const y=scrollY;refresh=()=>collections(c,y)}
 if(!c){
 if(!db.collections.length)el(browse,'p','Choose Collect on a sheet or in Marginalia.')
 for(const item of db.collections)btn(browse,item.name,()=>collections(item))
 return
 }
 c.items.forEach((item,i)=>{
 const e=entries.find(x=>x.id===item.entry),n=e?.notes.find(x=>x.id===item.note)
 if(!e||item.note&&!n)return
 el(browse,'time',e.date)
 const card=btn(browse,n?quote(e,n):e.title||'',()=>jump(e,n));card.className='entry'
 if(!n)readingEntry(card,e)
 if(n)btn(browse,'Comments · '+(n.comments?.length||0),()=>panel(e,n,'comment'))
 function move(j){c.items.splice(i,1);if(j!=null)c.items.splice(j,0,item);save();collections(c,scrollY)}
 if(i)btn(browse,'↑',()=>move(i-1))
 if(i<c.items.length-1)btn(browse,'↓',()=>move(i+1))
 btn(browse,'Remove',()=>move())
 })
 scrollTo(0,top)
}
function neighbors(e){
 return entries.filter(x=>x!==e&&(x.notes.some(n=>n.links?.includes(e.id))||e.notes.some(n=>n.links?.includes(x.id))))
}
function sky(rows,back,left=0,top=0){
 page('Connections');btn(browse,'← Back',back);el(browse,'h1','Connections')
 if(!rows.length){el(browse,'p','No entries in this period');return}
 const map=el(browse,'section');map.className='sky';map.style.height='62vh'
 const w=Math.max(300,map.clientWidth),h=map.clientHeight,points=[]
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');map.append(svg)
 rows.forEach((e,i)=>{
 let x,y,k=0
 do{
 const angle=k*2.4,r=86*Math.sqrt(k++)
 x=w/2+r*Math.cos(angle);y=h/2+r*Math.sin(angle)
 }while(x<75||x>w-75||y<65||points.some(p=>Math.abs(p.x-x)<148&&Math.abs(p.y-y)<125))
 points.push({x,y})
 const star=el(map,'div');star.style.left=x-72+'px';star.style.top=y-20+'px'
 btn(star,'✧ '+e.date,()=>jump(e))
 el(star,'br')
 btn(star,(e.title||e.text||'Blank sheet').slice(0,22),()=>jump(e))
 const more=neighbors(e).filter(x=>!rows.includes(x))
 if(more.length)btn(star,'＋ '+more.length,()=>sky([...rows,...more],back,map.scrollLeft,map.scrollTop))
 })
 svg.setAttribute('width',w);svg.setAttribute('height',Math.max(h,...points.map(p=>p.y+110)))
 rows.forEach((e,i)=>neighbors(e).forEach(x=>{
 const j=rows.indexOf(x);if(j<=i)return
 const line=document.createElementNS(svg.namespaceURI,'line')
 for(const [a,v] of Object.entries({x1:points[i].x,y1:points[i].y,x2:points[j].x,y2:points[j].y,stroke:'#ffe2ae55'}))line.setAttribute(a,v)
 svg.append(line)
 }))
 map.scrollTop=top;map.scrollLeft=left
 function remember(){const l=map.scrollLeft,t=map.scrollTop;refresh=()=>sky(rows,back,l,t)}
 remember();map.onscroll=remember
}
window.addEventListener('beforeunload',event=>{
 if(!$('#warning').hidden){event.preventDefault();event.returnValue=''}
})

function calendar(day,fromHeader=false){
 frame('Calendar')
 const d=el(thread,'input');d.type='date';d.value=day;d.ariaLabel='Date'
 function open(value){
  thread.close()
  if(fromHeader)dayFeed(value)
  else{period=value;overview=false;feed()}
 }
 btn(thread,'Day',()=>{if(d.value)open(d.value)})
 btn(thread,'Week',()=>{
  if(!d.value)return
  const date=new Date(d.value);date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7)
  const first=date.toISOString().slice(0,10)
  date.setUTCDate(date.getUTCDate()+6);open(first+'/'+date.toISOString().slice(0,10))
 })
 btn(thread,'Today',()=>open(today()))
 if(db.cloud)cloudMonth(d,open)
}
