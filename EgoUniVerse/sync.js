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
const rowsByClip=new WeakMap()
const releaseStill=new WeakMap()
// Dark mode has its own clips, composited on the dark page color.
const themed=query(document,'video[data-dark]').map(v=>({v,
 light:{file:v.dataset.file||v.getAttribute('src'),still:v.getAttribute('poster')||v.dataset.still},
 dark:{file:v.dataset.dark,still:v.dataset.darkStill}}))
function themeClips(mode){
 const page=document.documentElement
 if((page.dataset.clips||'light')===mode)return
 page.dataset.clips=mode
 const changed=new Set()
 for(const clip of themed){
  const {v}=clip, {file,still}=clip[mode]
  const box=v.parentElement, row=rowsByClip.get(v)
  const time=v.currentTime, running=!v.paused
  if(v.dataset.file)v.dataset.file=file
  if(v.dataset.still)v.dataset.still=still
  if(v.poster)v.poster=still
  if(box.classList.contains('still'))box.style.setProperty('--still','url("'+v.poster+'")')
  if(!v.hasAttribute('src'))continue
  if(row && !row.on){
   // Off screen: drop the old clip and load the new one when it comes into view.
   v.removeAttribute('src')
   v.load()
   delete box.dataset.shown
   continue
  }
  v.src=file
  if(time)v.currentTime=time
  if(!row){if(running)v.play().catch(()=>{});continue}
  if(row.active && !row.waiting){row.time=time;row.waiting=true}
  changed.add(groups.get(v.closest('[data-group]')))
 }
 changed.forEach(update)
}
themeClips(document.documentElement.dataset.theme==='dark'?'dark':'light')
function loadClip(v){
 if(v.hasAttribute('src'))return
 holdStill(v)
 v.preload='auto'
 v.src=v.dataset.file
}
function playClip(v,g,row){
 if(!v.paused || v.ended)return
 v.play().catch(error=>{
  if(error.name!=='NotAllowedError' || !row.active || row.blocked || !v.paused)return
  row.blocked=true
  update(g)
 })
}
function stopRow(row){
 row.active=false
 row.waiting=false
 for(const v of row.clips)v.pause()
}
function rewindRow(row){
 stopRow(row)
 for(const v of row.clips)if(v.currentTime)v.currentTime=0
}
function ready(v){
 return !v.seeking && (v.readyState>=3 || v.ended)
}
function syncRow(g,row){
 const clips=row.clips.filter(v=>!v.error)
 if(!clips.length)return false
 if(!row.active){
  row.active=true
  row.waiting=true
  row.time=clips[0].currentTime
  // Assign every source in one task, before asking any decoder to play.
  clips.forEach(loadClip)
 }
 if(row.waiting){
  // Safari may require play() to fetch data. Prime slow decoders immediately
  // but park ready peers on the common frame until the whole row can play.
  if(!clips.every(ready)){
   for(const v of clips){
    if(!ready(v) && !v.seeking)playClip(v,g,row)
    else if(!v.paused)v.pause()
   }
   return true
  }
  const ahead=clips.filter(v=>!v.ended && Math.abs(v.currentTime-row.time)>.025)
  if(ahead.length){
   for(const v of clips)v.pause()
   for(const v of ahead)v.currentTime=row.time
   return true
  }
  row.waiting=false
 }
 for(const v of clips)playClip(v,g,row)
 return true
}
function update(group){
 let playing=false, blocked=false
 for(const [box,row] of group.rows){
  if(!row.on || group.folded || document.hidden || !box.getClientRects().length){
   if(row.active)stopRow(row)
   continue
  }
  if(row.blocked)blocked=true
  if(group.paused || row.blocked)stopRow(row)
  else if(syncRow(group,row))playing=true
 }
 const b=group.button
 group.playing=playing && !blocked
 b.title=group.playing?'Pause videos':'Play videos'
 b.setAttribute('aria-label',b.title+' · '+group.label)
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
 update(g)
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
  const row=rowsByClip.get(v)
  const time=row.waiting ? row.time : v.currentTime
  const fraction=(round+(v.duration ? time/v.duration : 0))/rounds
  buttons[index].style.setProperty('--played',fraction)
  if(!prepared && fraction>.55 && !v.paused && !navigator.connection?.saveData){
   prepared=true
   clips[next()].forEach(loadClip)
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
  rewindRow(rowsByClip.get(leaders[old]))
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
  for(const event of ['playing','pause','seeked'])v.addEventListener(event,()=>{
   if(i===index)tick()
  })
  v.addEventListener('ended',()=>{
   if(i!==index || !v.ended)return
   if(round+1===rounds){select(next(),true);return}
   round++
   rewindRow(rowsByClip.get(v))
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
 const section=root.closest('section')
 const name=root.id==='overview' ? 'Overview' : root.querySelector('h2,h3,h4').textContent
 g.label=root.matches('details') ? section.querySelector('h3').textContent+' · '+name : name
 groups.set(root,g)
 if(root.matches('details')){
  g.folded=!root.open
  root.addEventListener('toggle',()=>{
   g.folded=!root.open
   update(g)
  })
 }
 for(const v of query(root,'video[data-file]')){
  v.loop=false
  v.defaultMuted=v.muted=v.playsInline=true
  v.addEventListener('click',()=>{if(v.paused)resume(g)})
  const box=v.closest('.pair,.flow,.array,[data-sync]')
  if(box.dataset.rate)v.defaultPlaybackRate=v.playbackRate=Number(box.dataset.rate)
  if(!g.rows.has(box))g.rows.set(box,{on:false,clips:[]})
  const row=g.rows.get(box)
  row.clips.push(v)
  rowsByClip.set(v,row)
  for(const event of ['canplay','playing','seeked','error'])v.addEventListener(event,()=>{
   if(row.active && (row.waiting || v.error))update(g)
  })
  v.addEventListener('waiting',()=>{
   if(!row.active || row.waiting || v.seeking || ready(v) || v.paused)return
   row.time=v.currentTime
   row.waiting=true
   update(g)
  })
 }
 for(const row of g.rows.keys())watch.observe(row)
 g.button.onclick=()=>{
  if(!g.playing)resume(g)
  else {g.paused=true;update(g)}
 }
 const choices=query(root,'.choices button')
 if(choices.length>1)playlist(root,g,choices)
 else for(const row of g.rows.values()){
  // Native looping lets each decoder wrap independently. Rewind the entire
  // row from one ended event and reuse the same startup synchronization.
  const leader=row.clips[0]
  leader.addEventListener('ended',()=>{
   if(!leader.ended)return
   rewindRow(row)
   update(g)
  })
 }
 update(g)
}
document.addEventListener('visibilitychange',()=>groups.forEach(g=>update(g)))
setInterval(()=>{
 if(document.hidden)return
 for(const g of groups.values()){
  if(g.paused)continue
  for(const row of g.rows.values()){
   if(!row.active || row.waiting)continue
   const [ref,...others]=row.clips.filter(v=>!v.paused&&v.readyState>=2&&!v.seeking)
   if(!ref)continue
   for(const v of others){
    if(Math.abs(v.duration-ref.duration)>.15)continue
    const d=Math.abs(v.currentTime-ref.currentTime)
    if(Math.min(d,Math.abs(v.duration-d))>.055 && ref.currentTime<v.duration && !v.seeking)v.currentTime=ref.currentTime
   }
  }
 }
},250)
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
  const row=rowsByClip.get(v)
  if(row && (!row.active || row.waiting))return
  const peers=row ? row.clips.filter(clip=>!clip.error) : [v]
  if(peers.some(clip=>clip.readyState<2 || clip.seeking || (clip.paused && !clip.currentTime)))return
  for(const peer of peers)releaseStill.get(peer)?.()
 }
 releaseStill.set(v,()=>{
  box.dataset.shown='1'
  box.classList.remove('still')
  box.style.removeProperty('--still')
  v.removeEventListener('playing',fallback)
  v.removeEventListener('timeupdate',progress)
  releaseStill.delete(v)
 })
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

{
 const button=document.getElementById('theme')
 const root=document.documentElement
 function themeState() {
  const dark=root.dataset.theme==='dark'
  button.setAttribute('aria-pressed',String(dark))
  button.title=dark?'Switch to light mode':'Switch to dark mode'
 }
 themeState()
 button.hidden=false
 button.addEventListener('click',()=>{
  const mode=root.dataset.theme==='dark'?'light':'dark'
  root.dataset.theme=mode
  themeClips(mode)
  themeState()
  try {localStorage.setItem('egouniverse.theme',mode)} catch {}
 })
}
