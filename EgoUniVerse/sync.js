const query=(root,selector)=>Array.from(root.querySelectorAll(selector))
const groups=new Map()
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
// Require a meaningful view before starting. For rows taller than the
// viewport, measure visibility against the available screen height.
const watch=new IntersectionObserver(entries=>{
 const changed=new Set()
 for(const {target,intersectionRect,boundingClientRect,rootBounds} of entries){
  const group=groups.get(target.closest('[data-group]'))
  const row=group.rows.get(target)
  const visible=intersectionRect.height/Math.max(1,Math.min(boundingClientRect.height,rootBounds?.height||innerHeight))
  const on=visible>=(row.on ? .18 : .45)
  if(on!==row.on){row.on=on;changed.add(group)}
 }
 changed.forEach(g=>update(g))
},{threshold:Array.from({length:51},(_,i)=>i/50)})
function bufferedStart(v){
 if(v.error || v.currentTime>0 || v.readyState===4)return true
 return v.buffered.length && v.buffered.end(0)>=Math.min(v.duration,1.4)
}
const touchDevice=navigator.maxTouchPoints>0 || matchMedia('(pointer: coarse)').matches
function start(v,time,group,row){
 holdStill(v)
 if(!v.getAttribute('src')){
  v.muted=true
  v.src=v.dataset.file
  if(time) {
   const peer=v.closest('.pair')?.querySelector('clip-frame:last-child video')
   v.addEventListener('loadedmetadata',()=>{
    if(peer && peer!==v && !peer.paused)v.currentTime=peer.currentTime%v.duration
   },{once:true})
  }
 }
 if(!v.paused)return
 if(time && v.readyState && Math.abs(time-v.currentTime)>.08)v.currentTime=time%v.duration
 v.play().catch(error=>{
  if(error.name!=='NotAllowedError' || group.paused || row.blocked || !v.paused)return
  if(!row.on || !v.getClientRects().length)return
  row.blocked=true
  update(group)
 })
}
function update(group,direct=false){
 let playing=false, blocked=false
 for(const row of group.rows.values()){
  const stopped=group.paused || row.blocked || group.folded || document.hidden
  if(row.on && row.blocked)blocked=true
  const time=row.clips.find(v=>!v.paused)?.currentTime||0
  // Mobile browsers may defer loading until play(). A tap must also reach
  // play() synchronously, before the browser expires the user gesture.
  if(!touchDevice && !direct && row.sync && row.on && !stopped && row.clips[0].getClientRects().length){
   for(const v of row.clips){
    if(v.getAttribute('src'))continue
    v.muted=true
    holdStill(v)
    v.preload='auto'
    v.src=v.dataset.file
   }
   if(row.clips.some(v=>!v.error && v.readyState<2))continue
   if(row.teaser && !row.clips.every(bufferedStart))continue
  }
  for(const v of row.clips){
   if(stopped || !row.on || !v.getClientRects().length)v.pause()
   else {
    start(v,time,group,row)
    playing ||= !v.paused
   }
  }
 }
 const b=group.button
 group.playing=playing && !blocked
 b.title=group.playing?'Pause videos':'Play videos'
 b.setAttribute('aria-label',b.title)
 b.textContent=group.playing?'Ⅱ':'▶'
}
function resume(g){
 g.paused=false
 // A newly selected panel hasn't reached IntersectionObserver yet.
 for(const [box,row] of g.rows){
  row.blocked=false
  const r=box.getBoundingClientRect()
  row.on=r.height>0 && r.top<innerHeight && r.bottom>0
 }
 update(g,true)
}
// The visible video is the clock. Buffering, pausing and scrolling away
// therefore stop the progress indicator and do not use up viewing time.
function playlist(root,g,buttons){
 const panels=query(root,'.panel')
 const clips=panels.map(p=>query(p,'video'))
 const leaders=clips.map(row=>row[0])
 const rounds=root.closest('#analysis') ? 2 : 1
 let index=0, frame=0, prepared=false, round=0
 const next=()=> (index+1)%buttons.length
 function paint(){
  const v=leaders[index]
  const fraction=(round+(v.duration ? v.currentTime/v.duration : 0))/rounds
  buttons[index].style.setProperty('--played',fraction)
  if(!prepared && fraction>.55 && !v.paused && !navigator.connection?.saveData){
   prepared=true
   for(const clip of clips[next()]){
    if(clip.hasAttribute('src'))continue
    holdStill(clip)
    clip.muted=true
    clip.preload='auto'
    clip.src=clip.dataset.file
   }
  }
 }
 function tick(){
  cancelAnimationFrame(frame)
  paint()
  if(!leaders[index].paused && !document.hidden)frame=requestAnimationFrame(tick)
 }
 function select(i,automatic=false){
  cancelAnimationFrame(frame)
  const old=index
  index=i
  round=0
  prepared=false
  for(const v of clips[old]){
   v.pause()
   if(v.currentTime)v.currentTime=0
  }
  buttons[old].style.removeProperty('--played')
  buttons.forEach((b,k)=>b.setAttribute('aria-pressed',k===i))
  panels.forEach((p,k)=>p.hidden=k!==i)
  // Opening a comparison starts at the corresponding scene. An already
  // open comparison has its own controls and should finish its own clip.
  if(buttons[i].closest('.scenes')){
   const match=query(root.parentElement,'.baselines .choices button').find(t=>t.textContent===buttons[i].textContent)
   if(match && (!automatic || !match.closest('details').open) && match.getAttribute('aria-pressed')!=='true')match.click()
  }
  if(!automatic && !g.paused && !g.folded)resume(g)
  else update(g)
  paint()
 }
 buttons.forEach((button,i)=>{
  button.onclick=()=>select(i)
  const v=leaders[i]
  for(const clip of clips[i])clip.loop=false
  for(const event of ['playing','pause','seeked'])v.addEventListener(event,()=>{
   if(i===index)tick()
  })
  v.addEventListener('ended',()=>{
   if(i!==index || !v.ended)return
   if(round+1===rounds){select(next(),true);return}
   round++
   for(const peer of clips[i]){peer.pause();peer.currentTime=0}
   update(g)
   paint()
  })
 })
 // Reserve the tallest panel so automatic changes do not move the next section.
 const intros=query(root,'.panel > .intro')
 const size=new ResizeObserver(()=>{
  if(!root.clientWidth || g.folded)return
  for(const p of panels){p.style.minHeight='';p.hidden=false}
  if(intros.length){
   for(const intro of intros)intro.style.minHeight=''
   const lines=Math.ceil(Math.max(...intros.map(p=>p.getBoundingClientRect().height)))
   for(const intro of intros)intro.style.minHeight=lines+'px'
  }
  const height=Math.ceil(Math.max(...panels.map(p=>p.getBoundingClientRect().height)))
  panels.forEach((p,k)=>{p.hidden=k!==index;p.style.minHeight=height+'px'})
 })
 size.observe(buttons[0].parentElement)
 root.querySelectorAll('[aria-live]').forEach(el=>el.setAttribute('aria-live','off'))
}
for(const root of query(document,'[data-group]')){
 const g={paused:reduced,button:root.querySelector('.play'),rows:new Map()}
 groups.set(root,g)
 if(root.matches('details')){
  g.folded=!root.open
  root.addEventListener('toggle',()=>{
   g.folded=!root.open
   update(g)
  })
 }
 for(const v of query(root,'video[data-file]')){
  v.defaultMuted=v.muted=v.playsInline=true
  v.addEventListener('click',()=>{if(v.paused)resume(g)})
  const row=v.closest('.pair,.flow,.array,[data-sync]')
  if(row?.dataset.rate)v.defaultPlaybackRate=v.playbackRate=Number(row.dataset.rate)
  const box=row
  if(!g.rows.has(box))g.rows.set(box,{on:false,clips:[],teaser:root.id==='overview',sync:root.id==='overview'||box.matches('[data-sync]') || !!box.closest('.panel')})
  if(g.rows.get(box).teaser){
   v.addEventListener('progress',()=>{if(v.paused && !v.currentTime)update(g)})
   v.addEventListener('canplaythrough',()=>update(g))
  }
  if(g.rows.get(box).sync){
   for(const event of ['loadeddata','canplay','error'])v.addEventListener(event,()=>update(g))
  }
  g.rows.get(box).clips.push(v)
 }
 for(const row of g.rows.keys())watch.observe(row)
 g.button.onclick=()=>{
  if(!g.playing)resume(g)
  else {g.paused=true;update(g)}
 }
 const choices=query(root,'.choices button')
 if(choices.length>1)playlist(root,g,choices)
 update(g)
}
document.addEventListener('visibilitychange',()=>groups.forEach(g=>update(g)))
setInterval(()=>{
 if(document.hidden)return
 for(const g of groups.values()){
  if(g.paused)continue
  for(const row of g.rows.values()){
   if(!row.on)continue
   const [ref,...others]=row.clips.filter(v=>!v.paused&&v.readyState>=2&&!v.seeking)
   if(!ref)continue
   for(const v of others){
    if(Math.abs(v.duration-ref.duration)>.15)continue
    const d=Math.abs(v.currentTime-ref.currentTime)
    if(Math.min(d,Math.abs(v.duration-d))>(row.sync ? .066 : .105) && ref.currentTime<v.duration && !v.seeking)v.currentTime=ref.currentTime
   }
  }
 }
},700)
let copyTimer
document.querySelector('#copy').onclick=async function(){
 const pre=document.querySelector('#bibtex pre')
 const label=this.querySelector('span')
 let copied=false
 try{
  await navigator.clipboard.writeText(pre.textContent)
  copied=true
 }catch{
  // The local HTTP preview may not expose the Clipboard API.
  const range=document.createRange()
  range.selectNodeContents(pre)
  const selection=getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
  try{copied=document.execCommand('copy')}catch{}
  if(copied)selection.removeAllRanges()
 }
 label.textContent=copied?'Copied':'Selected'
 this.classList.toggle('copied',copied)
 clearTimeout(copyTimer)
 copyTimer=setTimeout(()=>{label.textContent='Copy';this.classList.remove('copied')},2000)
}
// Safari can clear its native poster before the first frame is composited.
// Keep a separate still in the same crop until the video has a painted frame.
function holdStill(v){
 const box=v.parentElement
 if(box.classList.contains('still') || box.dataset.shown)return
 if(!v.poster)v.poster=v.dataset.still
 box.style.setProperty('--still','url("'+v.poster+'")')
 box.classList.add('still')
 function reveal(){
  if(v.readyState<2 || (v.paused && !v.currentTime))return
  box.dataset.shown='1'
  box.classList.remove('still')
  box.style.removeProperty('--still')
  v.removeEventListener('playing',fallback)
  v.removeEventListener('timeupdate',progress)
 }
 function fallback(){
  requestAnimationFrame(()=>requestAnimationFrame(reveal))
 }
 function progress(){
  if(v.currentTime>0 && !v.seeking)fallback()
 }
 // Some WebKit builds expose the frame callback but don't dispatch it.
 v.addEventListener('playing',fallback)
 v.addEventListener('timeupdate',progress)
 v.requestVideoFrameCallback?.(()=>requestAnimationFrame(reveal))
}
const posters=new IntersectionObserver(entries=>{
 for(const {target,isIntersecting} of entries){
  if(!isIntersecting)continue
  holdStill(target)
  posters.unobserve(target)
 }
},{rootMargin:'950px 0px'})
for(const v of query(document,'clip-frame video')){
 if(v.poster)holdStill(v)
 else posters.observe(v)
}
const sections=query(document,'.menu a').map(link=>[link,document.querySelector(link.hash)])
let active
function place(){
 const bottom=scrollY+innerHeight>=document.documentElement.scrollHeight-3
 const anchor=sections.find(([link])=>link.hash===location.hash)
 // On tall screens the last study and BibTeX can share the same scroll position.
 const current=bottom
  ? (anchor && anchor[1].getBoundingClientRect().top>=17 ? anchor : sections.at(-1))
  : sections.filter(([,node])=>node.getBoundingClientRect().top<=Math.min(innerHeight*.2,80)).at(-1)||sections[0]
 if(active===current)return
 active?.[0].removeAttribute('aria-current')
 current[0].setAttribute('aria-current','location')
 active=current
}
addEventListener('scroll',place,{passive:true})
addEventListener('resize',place)
addEventListener('hashchange',place)
place()

function openComparison(){
 const target=document.getElementById(location.hash.slice(1))
 if(target?.matches('details.baselines'))target.open=true
}
addEventListener('hashchange',openComparison)
openComparison()

const navButtons=query(document,'.nav-group button')
function collapseNav(){
 for(const button of navButtons)button.setAttribute('aria-expanded','false')
}
for(const button of navButtons){
 button.onclick=()=>{
  const open=button.getAttribute('aria-expanded')==='true'
  collapseNav()
  if(!open)button.setAttribute('aria-expanded','true')
 }
}
document.addEventListener('click',e=>{
 if(!e.target.closest('.nav-group button'))collapseNav()
})
document.addEventListener('focusin',e=>{
 if(!e.target.closest('.nav-group:has(button[aria-expanded=true])'))collapseNav()
})
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return
 navButtons.find(b=>b.getAttribute('aria-expanded')==='true')?.focus()
 collapseNav()
})

// The center template fills with positions before the normal map appears.
const unfolding=document.querySelector('.unfold-clip video')
if(unfolding){
 const [,center,normal]=query(unfolding.closest('.unfold-clip'),'.map-labels span')
 function labelMaps(){
  const label=unfolding.currentTime<5.3?'Template':'Position map'
  if(center.textContent!==label)center.textContent=label
  normal.hidden=unfolding.currentTime<6.3
 }
 for(const event of ['timeupdate','seeked','pause'])unfolding.addEventListener(event,labelMaps)
}
