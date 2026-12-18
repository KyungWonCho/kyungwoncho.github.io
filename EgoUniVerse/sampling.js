(() => {
"use strict";
// The original motion trace drives the web figure. Indices below are 30 fps source
// frames from layout.py, including the time of each new set of rendered maps.
for(const box of document.querySelectorAll('[data-loop]')){
 const {sigma,caps}=JSON.parse(box.querySelector('script').textContent)
 const film=box.querySelector('.pose-film')
 const buttons=[...box.querySelectorAll('.ls')]
 const rows=[...box.querySelectorAll('[data-on]')]
 const tiles=[...box.querySelectorAll('.mp')]
 const control=box.querySelector('.loop-play'), seek=box.querySelector('.loop-seek')
 const firstSourceFrame=15
 const phaseStart=[0,90,210,330,525,645,765]
 const holds=[82,164,316,502,635,752,782]
 const mapStart=[0,725,825,...Array.from({length:18},(_,i)=>891+i*7),1031]
 const sampleFrames=[82,782,846,...Array.from({length:18},(_,i)=>897+i*7),1045]
 const last=sigma.length-1
 const finalCaption={name:'Final pose',text:'The final pose gives the metric head-camera trajectory and SMPL-H body parameters directly.',math:''}
 let playing=!reduced,inView=false,raf,previous=''
 const field=s=>box.querySelector(s)
 // Link the projected maps directly to the clean pose on the rendered surface.
 const grid=field('.loop-grid'), surface=field('.mani'), projection=field('.mrow:last-child')
 const arrow=field('.update'), caption=arrow.querySelector('span')
 function route(){
  const bounds=grid.getBoundingClientRect()
  const pose=surface.getBoundingClientRect(), row=projection.getBoundingClientRect()
  const start=row.top-bounds.top+row.height/2
  const stacked=field('.maps').getBoundingClientRect().top>=pose.bottom
  const input=field('.mrow[data-on]').getBoundingClientRect()
  grid.style.setProperty('--render-y',(input.top-bounds.top+input.height/2)+'px')
  const x=pose.left-bounds.left+pose.width*(stacked ? .752 : .682)
  const y=pose.top-bounds.top+pose.height*(stacked ? .776 : .86)
  const edge=stacked?Math.min(bounds.width-3,row.right-bounds.left+22):x
  const from=stacked?row.right-bounds.left+4:row.left-bounds.left-6
  const radius=Math.min(12,Math.abs(from-edge)*.65)
  const corner=edge+(stacked?-radius:radius)
  const d=`M${from} ${start} H${corner} Q${edge} ${start} ${edge} ${start-radius}`+
   (stacked?` V${y+10} Q${edge} ${y} ${edge-10} ${y} H${x}`:` V${y}`)
  const left=stacked?edge-8:(edge+from)/2
  const top=stacked?field('.gut').getBoundingClientRect().top-bounds.top+15:start+6
  arrow.querySelector('.return-path').setAttribute('d',d)
  caption.style.left=left+'px'
  caption.style.top=top+'px'
 }
 const observer=new ResizeObserver(route)
 for(const el of [grid,surface,projection,field(".mrow.heads")])observer.observe(el)
 function draw(frame){
  const p=phaseStart.filter(f=>frame>=f).length
  const rate=p<=4 ? 2.5 : p===5 ? 2.2 : 1
  if(film.playbackRate!==rate)film.playbackRate=rate
  const i=mapStart.filter(f=>frame>=f).length-1
  const final=i===last
  if(previous===p+'/'+i)return
  previous=p+'/'+i
  box.dataset.phase=p
  box.classList.toggle('final-state',final)
  buttons.forEach((b,k)=>{
   b.classList.toggle('on',k===p-1)
   b.setAttribute('aria-pressed',String(k===p-1))
  })
  for(const r of rows)r.classList.toggle('on',final?r.hasAttribute('data-final'):r.dataset.on.split(' ').includes(String(p)))
  const c=final?finalCaption:caps[p-1]
  field('.lc-title i').textContent=p
  field('.lc-title span').textContent=c.name
  field('.lc-text').textContent=c.text
  field('.lc-math').innerHTML=c.math
  // The first re-render closes the re-noising step before the loop repeats.
  if(p===6)field('.render').classList.toggle('on',i>0)
  field('.render span').textContent=i>0?'re-render':'render'
  field('.mx-title').textContent=final?'Maps of the final pose':'Maps of the noisy pose'
  for(const tile of tiles){
   const n=Number(tile.dataset.n)
   tile.style.backgroundPosition=i<n?(i/(n-1)*100)+'% 0':''
  }
  seek.value=i
  seek.style.setProperty("--progress",100*i/last+"%")
  const label=final?'0':sigma[i].toFixed(2)
  field('.loop-sig').textContent=label
  seek.setAttribute('aria-valuetext','Noise level '+label)
 }
 function tick(){
  cancelAnimationFrame(raf)
  if(!film.seeking)draw(firstSourceFrame+Math.floor(film.currentTime*30+.001))
  if(!film.paused&&!document.hidden)raf=requestAnimationFrame(tick)
 }
 function update(){
  box.classList.toggle('paused',!playing)
  control.setAttribute('aria-label',playing?'Pause':'Play')
  if(playing&&inView&&!document.hidden){
   if(film.paused)film.play().catch(e=>{
    if(e.name==='NotAllowedError'){playing=false;update()}
   })
  }else film.pause()
 }
 function select(frame){
  playing=false
  update()
  if(film.readyState===0&&film.networkState===HTMLMediaElement.NETWORK_IDLE)film.load()
  film.currentTime=(frame-firstSourceFrame+.25)/30
  draw(frame)
 }
 buttons.forEach((b,k)=>b.addEventListener('click',()=>select(holds[k])))
 seek.max=last
 seek.addEventListener('input',()=>select(sampleFrames[Number(seek.value)]))
 control.addEventListener('click',()=>{
  playing=!playing
  if(playing&&box.classList.contains('final-state'))film.currentTime=0
  update()
 })
 film.loop=true
 film.muted=true
 for(const e of ['playing','seeked','pause'])film.addEventListener(e,tick)
 document.addEventListener('visibilitychange',update)
 draw(0)
 update()
 new IntersectionObserver(([entry])=>{
  inView=entry.intersectionRatio>=.35
  update()
 },{threshold:[0,.35]}).observe(box)
}
})();
