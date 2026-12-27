// Margin signs, one hand per theme: a pen on paper (Basic), fine glass (Frosted Light), soft rounded forms (Cloud).
// The silhouettes stay the same, so a sign keeps its meaning when the theme changes. The stored characters do not change.
// Each shape is [line, filled detail]. All three hands are in the markup and journal-signs.css shows one of them.
const chain='M10 13.2a4.7 4.7 0 0 0 7 .5l3-3a4.7 4.7 0 0 0-6.6-6.6L11.7 5.8M14 10.8a4.7 4.7 0 0 0-7-.5l-3 3a4.7 4.7 0 0 0 6.6 6.6L12.3 18.2'
const hands={
 ink:{
  '☆':['M12.3 2.6C13 5 13.7 7 14.7 9.2C16.9 9.3 19 9.1 21.5 9.3C19.7 11 17.9 12.3 16 13.9C16.7 16.2 17.5 18.2 18 20.8C15.9 19.6 14 18.3 12 16.9C10.1 18.4 8.3 19.5 6 20.9C6.6 18.5 7.4 16.4 7.9 14.1C6.1 12.6 4.3 11.4 2.5 9.5C4.9 9.3 7.1 9.5 9.3 9.3C10.2 7.2 11 5.3 11.5 3.4'],
  '✧':['M12.4 2.5C12.6 8.3 15.2 11.3 21.6 11.7C15.5 12.7 12.9 15.3 12.2 21.5C11.2 15.7 8.7 12.9 2.5 12.4C8.5 11.2 11.2 8.9 11.8 3.9'],
  '□':['M4.6 5C9.5 5.3 14 4.6 19.4 5C18.9 9.7 19.5 14.2 19 19.3C14.2 18.9 9.6 19.6 5 19C5.4 14 4.7 9.3 5.3 3.5'],
  '↗':['M4.3 19.9C8.4 15.7 13 10.7 19.4 4.8','M11.2 5.7C14 5.6 16.8 5.2 19.8 4.5C19.3 7.3 19 10 19.1 13'],
  '?':['M7.5 8.6C7.5 5.2 9.9 3.3 12.7 3.5C15.7 3.7 17.3 6 16.4 8.6C15.5 11.2 12.2 11.5 12.2 15.4'],
  comment:['M3.9 5.2C9 4.4 15.5 4.5 20.1 4.9C20.7 8.7 20.5 12.7 19.9 16.5C16.8 17 14.2 16.8 11.5 17C10.1 18.7 8.6 20.2 6.7 21.4C7.3 19.9 7.4 18.5 7.2 17C6 16.9 5 16.8 4 16.5C3.4 12.7 3.4 8.8 4.3 4.2'],
  link:['M10.2 13.4C12.2 16 15 15.9 17 13.7C18.3 12.3 19.6 11.2 20.5 9.7C21.8 7.3 20.7 4.5 18.3 3.7C15.7 2.9 13.9 4.5 12 6.2','M13.9 10.5C12 8.2 9.1 8.1 7.1 10.2C5.8 11.6 4.3 12.7 3.5 14.3C2.3 16.7 3.5 19.4 5.9 20.2C8.3 21 10.2 19.5 12 17.7'],
  under:['M6.6 3.6C6.3 7.5 6 13.8 11.7 14.2C17.4 14.5 17.7 8.7 17.3 3.5','M4 19.6C9 18.9 14.5 19.7 20.3 18.9']
 },
 glass:{
  '☆':['M12 2.9L14.4 9.4L21.3 9.7L15.9 14L17.8 20.6L12 16.8L6.2 20.6L8.1 14L2.7 9.7L9.6 9.4Z'],
  '✧':['M12 2.3C12.7 8.7 15.3 11.3 21.7 12C15.3 12.7 12.7 15.3 12 21.7C11.3 15.3 8.7 12.7 2.3 12C8.7 11.3 11.3 8.7 12 2.3Z'],
  '□':['M7 4.5H17A2.5 2.5 0 0 1 19.5 7V17A2.5 2.5 0 0 1 17 19.5H7A2.5 2.5 0 0 1 4.5 17V7A2.5 2.5 0 0 1 7 4.5Z'],
  '↗':['M6 18L19 5','M10.5 5H19V13.5'],
  '?':['M8 8.2A4.1 4.1 0 1 1 13.7 12C12.4 12.7 12 13.6 12 15.2'],
  comment:['M6 4.5H18A3 3 0 0 1 21 7.5V14A3 3 0 0 1 18 17H12.2L7.5 21V17H6A3 3 0 0 1 3 14V7.5A3 3 0 0 1 6 4.5Z'],
  link:[chain],
  under:['M7 3.5V9.2A5 5 0 0 0 17 9.2V3.5','M4.5 19.5H19.5']
 },
 air:{
  '☆':['M10.9 4.5Q12 2.3 13.1 4.5L14.2 6.7Q15.2 8.5 17.2 8.9L19.6 9.2Q22.1 9.6 20.3 11.4L18.6 13.1Q17.1 14.6 17.5 16.6L17.8 19Q18.2 21.5 16 20.3L13.9 19.3Q12 18.3 10.1 19.3L8 20.3Q5.8 21.5 6.2 19L6.5 16.6Q6.9 14.6 5.4 13.1L3.7 11.4Q1.9 9.6 4.4 9.2L6.8 8.9Q8.8 8.5 9.8 6.7Z'],
  '✧':['M12 2.8C13 2.8 13.3 8.2 14.6 9.4C15.8 10.7 21.2 11 21.2 12S15.8 13.3 14.6 14.6C13.3 15.8 13 21.2 12 21.2S10.7 15.8 9.4 14.6C8.2 13.3 2.8 13 2.8 12S8.2 10.7 9.4 9.4C10.7 8.2 11 2.8 12 2.8Z'],
  '□':['M12 4C18.2 4 20 5.8 20 12S18.2 20 12 20S4 18.2 4 12S5.8 4 12 4Z'],
  '↗':['M4.8 18.8C7 12.5 11.3 8.2 18.7 6.3','M12.6 4.6C14.7 4.9 16.8 5.4 19 6.2C18 8.3 16.9 10.2 15.5 12'],
  '?':['M7.8 8.3A4.3 4.3 0 1 1 13.7 12C12.5 12.6 12 13.5 12 14.9'],
  comment:['M12 4C17 4 21 7 21 11.2S17 18.4 12 18.4C11 18.4 10 18.3 9.2 18L5.2 20.4L5.8 16.6C4 15.3 3 13.4 3 11.2C3 7 7 4 12 4Z'],
  link:[chain],
  under:['M7 3.8V9A5 5 0 0 0 17 9V3.8','M5 19.6Q12 18 19 19.6']
 }
}
// Small filled details: the point of a question, the star an exploration sets out from.
const points={ink:{'?':[12.3,19.7,1.15]},glass:{'?':[12,19.2,1.15],'↗':[6,18,1.7]},air:{'?':[12,19.3,1.4]}}
// Shapes that enclose a space may hold a little light or colour.
const hollow=['☆','✧','□','comment']

function drawSign(kind){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 const add=(to,name,values)=>{const node=document.createElementNS(svg.namespaceURI,name);for(const k in values)node.setAttribute(k,values[k]);to.append(node);return node}
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true')
 svg.classList.add('sign')
 if(kind==='gold'||kind==='blue'){
  svg.classList.add('swatch',kind==='gold'?'honey':'azure')
  add(svg,'path',{class:'ink',d:'M2.5 8.6C8 6.8 15 7.6 21.3 6.6C20.7 10 21.8 13.2 21.1 16.7C15 17.6 9 16.5 2.9 17.7C3.4 14.5 2.1 11.7 2.5 8.6Z'})
  add(svg,'circle',{class:'glass',cx:12,cy:12,r:8.5})
  add(svg,'path',{class:'air',d:'M12 3.5C17.5 3.5 21 6.8 21 11.8S17.3 20.5 11.8 20.5S3 17.2 3 12.2S6.5 3.5 12 3.5Z'})
  return svg
 }
 if(kind==='…'){for(const cx of [5,12,19])add(svg,'circle',{class:'point',cx,cy:12,r:1.5});return svg}
 for(const hand in hands){
  const g=add(svg,'g',{class:hand})
  for(const d of hands[hand][kind])add(g,'path',{d,pathLength:1,...(hollow.includes(kind)?{class:'hollow'}:{})})
  const p=points[hand][kind]
  if(p)add(g,'circle',{class:'point',cx:p[0],cy:p[1],r:p[2]})
 }
 return svg
}
function icon(button,kind){button.replaceChildren(drawSign(kind))}

// A sign that has just been set arrives once. Later redraws of the page continue the same arrival.
let newSign=null
function signSet(note,kind){newSign={note,kind,at:performance.now()}}
function signArrives(button,note,kind){
 if(!newSign||newSign.note!==note||newSign.kind!==kind)return
 const since=performance.now()-newSign.at
 if(since>900){newSign=null;return}
 button.classList.add('arriving');button.style.setProperty('--since',-since+'ms')
}

// The dots beside the text belong to one line at a time. They fade on the line they leave and appear on the next.
function moveDots(top){
 for(const dot of [$('#dot'),add]){
  if(dot.style.top===top)continue
  if(!stillness.matches&&innerWidth>650){
   const seen=getComputedStyle(dot)
   if(+seen.opacity>.1&&seen.visibility!=='hidden'&&!dot.hidden){
    const trace=dot.cloneNode(true)
    trace.removeAttribute('id');trace.removeAttribute('title');trace.className='leaving';trace.tabIndex=-1;trace.ariaHidden='true'
    const {left,width,height,color,font,lineHeight}=seen
    Object.assign(trace.style,{left,right:'auto',width,height,minHeight:0,color,font,lineHeight,textAlign:'center'})
    dot.after(trace)
    trace.animate([{opacity:seen.opacity,scale:1},{opacity:0,scale:.4}],{duration:420,easing:'ease-out',fill:'forwards'}).finished.then(()=>trace.remove(),()=>trace.remove())
   }
   dot.animate([{opacity:0,scale:.3},{scale:1}],{duration:520,easing:'cubic-bezier(.2,.7,.25,1)'})
  }
  dot.style.top=top
 }
}
// A line that already carries signs needs no dot.
function away(on){add.classList.toggle('away',on);add.inert=on}
