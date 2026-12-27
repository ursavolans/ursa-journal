// The editor owns nested objects. Diff only the records represented by that view,
// so an unrelated edit never deletes a detached passage or an unused topic.
let snapshot=new Map(), topicIds=new Map(), syncError='', deferred=false
const sortRows=(a,b)=>a.sortKey.localeCompare(b.sortKey)
function readJournal(){
 const previous=new Map(entries.map(e=>[e.id,e]))
 const rows=new Map(), notes=new Map(), lists=new Map()
 const topics=new Map(store.all('topic').map(t=>[t.id,t.name]))
 topicIds=new Map([...topics].map(([id,name])=>[norm(name),id]))
 for(const r of store.all('entry').sort((a,b)=>b.writtenAt.localeCompare(a.writtenAt))){
  const e=previous.get(r.id)||{}
  Object.assign(e,{id:r.id,text:r.text,date:r.localDate,time:r.localTime,writtenAt:r.writtenAt,tz:r.tz,
   title:r.title,dream:r.kind==='dream',kind:r.kind,keep:r.meta?.keep,doc:r.doc,meta:r.meta,photoLayout:r.meta?.photoLayout,tags:[],notes:[],photo:null,photoId:null})
  rows.set(e.id,e)
 }
 for(const t of store.all('entryTopic'))if(topics.has(t.topicId))
  rows.get(t.entryId)?.tags.push({name:topics.get(t.topicId),pos:t.pos})
 for(const f of store.all('fragment')){
  const e=rows.get(f.entryId)
  if(!e||f.detached||f.end>e.text.length||f.start>=f.end)continue
  const fmt=e.doc?.ursa?.[f.id]
  const n={id:f.id,start:f.start,end:f.end,sign:f.signs[0],extra:f.signs.slice(1),under:f.underline,color:f.color,
   bold:fmt?.bold,italic:fmt?.italic,url:/^https?:\/\//i.test(fmt?.url)?fmt.url:null,comments:[],links:[],continued:[]}
  e.notes.push(n);notes.set(n.id,n)
 }
 for(const c of store.all('comment').sort((a,b)=>a.writtenAt.localeCompare(b.writtenAt)))
  notes.get(c.fragmentId)?.comments.push({...c,date:new Date(c.writtenAt).toLocaleDateString('sv-SE',{timeZone:c.tz})})
 for(const l of store.all('link')){
  const n=notes.get(l.fragmentId)
  n?.links.push(l.targetEntryId)
  if(l.continuation)n?.continued.push(l.targetEntryId)
 }
 for(const a of store.all('attachment')){
  const e=rows.get(a.entryId)
  if(e){e.photoId=a.id;e.photo=store.photoUrl(a.id)}
 }
 for(const c of store.all('collection').sort(sortRows)){
  const list=db.collections.find(x=>x.id===c.id)||{}
  lists.set(c.id,Object.assign(list,{id:c.id,name:c.name,items:[]}))
 }
 for(const i of store.all('collectionItem').sort(sortRows))
  lists.get(i.collectionId)?.items.push({entry:i.entryId,note:i.fragmentId||undefined})
 db.entries=entries=[...rows.values()]
 db.collections=[...lists.values()]
 const defaults=store.get('setting','default-filter')?.value
 db.defaults=Array.isArray(defaults)?defaults.map(n=>n==='@dream'?dreamKey:n):[]
 snapshot=project()
}
function project(){
 const {ids,localNow}=UrsaJournalStore,out=new Map()
 const add=(type,id,fields)=>out.set(type+':'+id,{type,id,fields})
 const order=i=>String(i).padStart(10,'0')
 for(const e of entries){
  if(!e.writtenAt){const now=localNow();e.writtenAt=now.writtenAt;e.tz=now.tz}
  const formats={}
  for(const n of e.notes){
   n.id??=uid()
   if(n.bold||n.italic||n.url)formats[n.id]={bold:!!n.bold,italic:!!n.italic,url:n.url||null}
  }
  add('entry',e.id,{writtenAt:e.writtenAt,tz:e.tz,localDate:e.date,localTime:e.time||'00:00',
   kind:e.dream?'dream':e.kind==='dream'?null:e.kind??null,title:e.title||null,text:e.text,
   meta:{...e.meta,keep:!!e.keep,photoLayout:e.photoLayout||null},doc:{...e.doc,ursa:formats}})
  for(const t of e.tags){
   const key=norm(t.name)
   if(!topicIds.has(key))topicIds.set(key,uid())
   const topicId=topicIds.get(key)
   add('topic',topicId,{name:t.name})
   add('entryTopic',ids.entryTopic(e.id,topicId),{entryId:e.id,topicId,pos:t.pos})
  }
  for(const n of e.notes){
   add('fragment',n.id,{entryId:e.id,...UrsaAnchors.makeAnchor(e.text,n.start,n.end),
    signs:[...new Set([n.sign,...n.extra||[]].filter(Boolean))],color:n.color||null,underline:!!n.under,detached:false})
   for(const c of n.comments||[]){
    c.id??=uid()
    if(!c.writtenAt)Object.assign(c,localNow())
    add('comment',c.id,{fragmentId:n.id,writtenAt:c.writtenAt,tz:c.tz,text:c.text})
   }
   for(const id of n.links||[])add('link',ids.link(n.id,id),{fragmentId:n.id,sourceEntryId:e.id,targetEntryId:id,continuation:!!n.continued?.includes(id)})
  }
 }
 db.collections.forEach((c,i)=>{
  c.id??=uid();add('collection',c.id,{name:c.name,sortKey:order(i)})
  c.items.forEach((item,j)=>add('collectionItem',ids.collectionItem(c.id,item.entry,item.note),
   {collectionId:c.id,entryId:item.entry,fragmentId:item.note||null,sortKey:order(j)}))
 })
 add('setting','default-filter',{value:db.defaults.map(n=>n===dreamKey?'@dream':n)})
 return out
}
// Changing the appearance never queues a mutation on the server.
function saveDisplay(){
 if(!store)return save()
 try{localStorage.setItem('ursa.display',JSON.stringify({dark:db.dark,cloud:db.cloud,sky:db.sky,skyMemory:db.skyMemory,skies:db.skies,windowLight:db.windowLight,azimuth:db.azimuth,frost:db.frost,frostNight:db.frostNight,frostPlain:db.frostPlain,size:db.size,width:db.width,header:db.header,plain:db.plain}))}catch{}
}
function syncJournal(){
 const next=project(),ops=[]
 for(const [k,r] of next)if(JSON.stringify(snapshot.get(k)?.fields)!==JSON.stringify(r.fields))ops.push(r)
 for(const [k,r] of snapshot)if(!next.has(k)){
  if(r.type==='fragment')ops.push({...r,fields:{detached:true}})
  if(['entryTopic','collectionItem'].includes(r.type))ops.push({...r,fields:null})
 }
 snapshot=next
 if(!ops.length)return
 ops.sort((a,b)=>UrsaJournalStore.ORDER.indexOf(a.type)-UrsaJournalStore.ORDER.indexOf(b.type))
 const apply=(tx,r)=>r.fields?tx.put(r.type,r.id,r.fields):tx.remove(r.type,r.id)
 return ops.length===1?apply(store,ops[0]):store.atomic(tx=>ops.forEach(r=>apply(tx,r)))
}
function deleteStoredEntry(e){
 snapshot=project()
 return store.remove('entry',e.id,{confirm:true})
}
function renameStoredTopic(name,value,other){
 const from=topicIds.get(norm(name))
 topicIds.delete(norm(name))
 if(!other){topicIds.set(norm(value),from);return}
 const into=topicIds.get(norm(other))
 store.mergeTopic(from,into)
 // The merge already transfers membership on the server.
 const next=project()
 for(const [k,r] of snapshot)if(r.type==='entryTopic'&&r.fields.topicId===from)snapshot.delete(k)
 for(const [k,r] of next)if(r.type==='entryTopic'&&r.fields.topicId===into)snapshot.set(k,r)
}
function updateStatus(s=store.status()){
 $('#sync').textContent=syncError||s.label
 $('#sync').dataset.state=syncError?'error':s.state
 $('#sync').disabled=!s.conflicts
 $('#warning').hidden=s.localSaving&&!syncError
}
function showConflicts(){
 const h=store.conflicts()[0]
 if(!h)return
 frame('Choose a version · '+h.type)
 for(const [label,choice,version] of [['Keep this device','mine',h.mine],['Use server version','theirs',h.server]]){
  el(thread,'p',version?.text??JSON.stringify(version))
  btn(thread,label,async()=>{await store.resolveConflict(h.type,h.id,choice);thread.close();reloadView()})
 }
}
function reloadView(){
 if(thread.open||target||store.status().pending||store.status().conflicts){deferred=true;return}
 deferred=false
 const old=data.text,from=field.selectionStart,to=field.selectionEnd,wasSaved=entries.includes(data)
 readJournal()
 if(!browse.hidden){refresh?.();return}
 if(wasSaved&&!entries.includes(data)){data=writing=entry('',today());editor(data);return}
 if(old!==data.text){field.value=data.text;field.setSelectionRange(from,to)}
 sources(data);stamp();toolsFor(data);draw()
}
async function startJournal(){
 if(location.protocol!=='file:'){
  const info=await fetch('/api/info')
  if(info.status===401){location.replace('/login');return}
  if(!info.ok&&info.status!==404)throw Error('Journal unavailable')
  if(info.ok&&info.headers.get('content-type')?.includes('application/json')){
   for(const file of ['anchors','journal-store'])await new Promise((ok,fail)=>{
    const script=document.createElement('script')
    script.onload=ok;script.onerror=fail;script.src='/_journal/'+file+'.js';document.head.append(script)
   })
   store=await UrsaJournalStore.open()
   demo=store.space==='demo'
   entries=[];db={entries,collections:[],defaults:[]}
   try{Object.assign(db,JSON.parse(localStorage.getItem('ursa.display')||'{}'))}catch{}
   readJournal();excluded=[...db.defaults];data=writing=entry('',today())
   $('#sync').hidden=false;$('#sync').onclick=showConflicts
   store.on('change',ev=>{if(ev.origin==='remote')reloadView()})
   store.on('status',s=>{updateStatus(s);if(deferred&&!s.pending)reloadView()})
   store.on('signed-out',()=>{syncError='Signed out';updateStatus()})
   for(const event of ['error','protected','exists','rolled-back'])store.on(event,()=>{syncError='Not saved';updateStatus()})
   new MutationObserver(()=>{if(deferred&&!target)reloadView()}).observe(palette,{attributes:true,attributeFilter:['hidden']})
   thread.addEventListener('close',()=>{if(deferred)reloadView()})
   updateStatus()
  }
 }
 paper.hidden=false;appearance();editor(data);initLight()
 if(!store)save()
 document.fonts.ready.then(draw)
}
startJournal().catch(err=>{console.error(err);document.body.textContent='Could not open journal. Check your connection and reload.'})
