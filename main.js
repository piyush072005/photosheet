import './style.css'
import {enhanceDetail} from './enhance.js'
import {shiftEdge} from './mask.js'
import {precisionSaved} from './model-cache.js'
import {setupTemplates} from './templates.js'
import {createIcons,BookmarkPlus,FolderOpen,ScanFace,CircleHelp,ShieldCheck,Upload,ImagePlus,Crop,Printer,ArrowLeft,ZoomOut,ZoomIn,RotateCw,RefreshCcw,ArrowRight,Download,FileText} from 'lucide'
createIcons({icons:{BookmarkPlus,FolderOpen,ScanFace,CircleHelp,ShieldCheck,Upload,ImagePlus,Crop,Printer,ArrowLeft,ZoomOut,ZoomIn,RotateCw,RefreshCcw,ArrowRight,Download,FileText}})
const $ = s => document.querySelector(s)
// Optional on static hosts. A browser without service workers still uses
// the same model and can store its weights in Cache Storage.
if(import.meta.env.PROD&&'serviceWorker' in navigator){
  navigator.serviceWorker.register(new URL('precision-worker.js',document.baseURI)).catch(()=>{})
}
const canvas=$('#result'), ctx=canvas.getContext('2d',{willReadFrequently:true}), zoom=$('#zoom'), status=$('#status')
let img, detector, face, angle=0, cx,cy,w,h,scale
let pages=[],pageIndex=0
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
function show(id){
  for(const section of document.querySelectorAll('main>section')) section.hidden=section.id!==id
  status.textContent=''
  window.scrollTo(0,0)
}
$('#help').onclick=()=>$('dialog').showModal()
$('#close').onclick=()=>$('dialog').close()
import { pack, capacity, paperSize } from './packing.js'
const people=[]
let queue=[], batchSize=0, editing=null, filename, colorId,batchStyle
$('#trySample').onclick=async()=>{
  $('#trySample').disabled=true
  try{
    const response=await fetch($('.prints img').src)
    if(!response.ok)throw Error('Sample unavailable')
    startBatch([new File([await response.blob()],'Sample portrait.png',{type:'image/png'})])
  }catch{status.textContent='Could not load the sample. Please choose a photo.'}
  finally{$('#trySample').disabled=false}
}
document.addEventListener('paste',event=>{
  if($('dialog[open]')||$('main').inert||!$('#editor').hidden)return
  const images=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith('image/'))
  if(images.length){event.preventDefault();startBatch(images)}
})
$('#startOver').onclick=()=>{
  if(window.confirm('Clear all photos and start again? Your saved templates will stay in this browser.'))location.reload()
}
$('.brand').onclick=event=>{
  if(!$('#home').hidden){event.preventDefault();$('#startOver').click()}
}
function pick(replace){
  $('#file').multiple=!replace
  $('#file').click()
}
$('#upload').onclick=$('#add').onclick=()=>pick(false)
$('#replace').onclick=()=>pick(true)
$('#file').onchange=e=>{
  const files=Array.from(e.target.files)
  e.target.value=''
  if(files.length) e.target.multiple?startBatch(files):advance(files[0])
}
const drop=$('#drop')
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
drop.ondragleave=()=>drop.classList.remove('over')
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');startBatch(Array.from(e.dataTransfer.files))}
function startBatch(files){
  batchStyle=null
  $('#repeatStyle').checked=false
  editing=null
  queue=files
  batchSize=files.length
  advance()
}
function editorTitle(){
  $('#batchOption').hidden=!queue.length
  $('#filename').textContent=(editing?'Editing':('Photo '+(batchSize-queue.length)+' of '+batchSize))+' · '+filename
  $('#skip').textContent=editing?'Cancel':'Skip photo'
  $('#confirm').firstChild.textContent=queue.length?'Confirm & next':'Confirm crop'
  show('editor')
}
async function advance(replacement){
  const main=$('main')
  main.inert=true
  let skipped=0
  try{
    while(replacement||queue.length){
      const file=replacement||queue.shift()
      if(await loadPhoto(file)){
        filename=file.name
        editorTitle()
        // Show the new portrait before a potentially long batch cutout.
        if(remove.checked){
          main.inert=false
          await remove.onchange()
        }
        return
      }
      skipped++
      if(replacement)return
    }
    if(people.length)openLayout()
    else show('home')
  }finally{
    main.inert=false
    if(skipped) status.textContent=skipped+' invalid file(s) skipped. Use JPG, PNG or WebP up to 20 MB each.'
  }
}
$('#skip').onclick=()=>advance()
async function detect(image){
  const {Human}=await import('@vladmandic/human')
  detector??=new Human({backend:'cpu',modelBasePath:new URL('./',document.baseURI).href,cacheSensitivity:0,
    filter:{enabled:false},body:{enabled:false},hand:{enabled:false},object:{enabled:false},gesture:{enabled:false},
    face:{enabled:true,detector:{maxDetected:2,rotation:false,skipFrames:0,skipTime:0},
      mesh:{enabled:false},iris:{enabled:false},description:{enabled:false},emotion:{enabled:false},antispoof:{enabled:false},liveness:{enabled:false}}})
  const thumb=document.createElement('canvas'), k=Math.min(1,640/Math.max(image.width,image.height))
  thumb.width=Math.max(1,Math.round(image.width*k))
  thumb.height=Math.max(1,Math.round(image.height*k))
  thumb.getContext('2d').drawImage(image,0,0,thumb.width,thumb.height)
  const result=await detector.detect(thumb)
  return result.face.length===1 ? result.face[0].box.map(n=>n/k) : null
}

async function loadPhoto(file){

  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024**2){
    status.textContent='Choose a JPG, PNG or WebP file up to 20 MB.'
    return
  }

  status.textContent='Preparing your crop…'
  const url=URL.createObjectURL(file)
  try{
    const image=new Image()
    image.src=url
    await image.decode()
    const [box,saved]=await Promise.all([
      detect(image).catch(err=>{console.warn(err);return null}),
      precisionSaved()
    ])
    face=box
    img=image
    const style=editing??batchStyle
    $('#size').value=style?.size??'35,45'
    $('#custom').value=style?.custom??'#b5dcfa'
    mask=null
    masks={}
    showPrecisionState(saved)
    // Reuse an explicit batch choice, otherwise every new file starts with Precision.
    method.value=batchStyle?.method??'precision'
    resetBrush()
    setDetail(style)
    remove.checked=false
    colors.hidden=true
    progress.textContent=''
    chooseColor(style?.colorId??'white')
    reset()
    remove.checked=batchStyle?.removed??true
    return true
  }catch(err){status.textContent='Could not open this image. Try another photo.'}
  finally{URL.revokeObjectURL(url)}
}
function dimensions(){
  return angle%2 ? [img.height,img.width] : [img.width,img.height]
}
function reset(){
  angle=0
  ;[w,h]=$('#size').value.split(',').map(Number)
  canvas.parentElement.style.setProperty('--aspect',w/h)
  canvas.width=Math.round(w*600/25.4)
  canvas.height=Math.round(h*600/25.4)
  cx=img.width/2;cy=img.height/2;zoom.value=1
  if(face){
    const [x,y,bw,bh]=face
    cx=x+bw/2;cy=y+bh*.54
    zoom.value=.57*Math.min(img.height,img.width*h/w)/bh
    // Keep headroom when a wide format limits the vertical crop.
    const cropHeight=Math.min(img.height,img.width*h/w)/Number(zoom.value)
    if(w>=h)cy=Math.min(cy,y+cropHeight*.44-bh*.34)
  }
  $('#tip').textContent=(face?'Auto-cropped around your face. ':'Centered crop applied. ' )+'Drag the photo and zoom to adjust the framing.'
  draw()
}
const remove=$('#remove'), colors=$('#colors'), progress=$('#progress')
const enhance=$('#enhance'),strength=$('#strength')
const compare=$('#compare'),original=$('#original'),reveal=$('#reveal')
function positionDivider(){
  const value=Number(reveal.value)
  $('#comparison').style.setProperty('--split',value+'%')
  $('.beforeLabel').hidden=value<32
  $('.afterLabel').hidden=value>68
  reveal.setAttribute('aria-valuetext',value+'% original, '+(100-value)+'% edited')
}
function comparing(on){
  $('#comparison').hidden=!on
  compare.setAttribute('aria-pressed',String(on))
  compare.textContent=on?'Back to edited photo':'Compare before & after'
  canvas.tabIndex=on?-1:0
  $('#guideToggle').disabled=on
  $('#guides').hidden=on||!$('#guideToggle').checked
  if(on){
    reveal.value=50
    positionDivider()
    draw()
    reveal.focus({preventScroll:true})
  }
}
compare.onclick=()=>comparing($('#comparison').hidden)
reveal.oninput=positionDivider
reveal.onkeydown=e=>{
  if(e.key==='Escape'){comparing(false);compare.focus()}
}
function setDetail(style){
  comparing(false)
  enhance.checked=!!style?.enhanced
  strength.value=style?.strength??45
  $('#clarity').hidden=!enhance.checked
  $('#amount').textContent=strength.value+'%'
}
enhance.onchange=strength.oninput=()=>{
  $('#clarity').hidden=!enhance.checked
  $('#amount').textContent=strength.value+'%'
  draw()
}
let mask, background,masks={}
const method=$('#cutoutModel')
let storageUnavailable=false
function showPrecisionState(saved){
  method.querySelector('[value="precision"]').textContent=saved?'Precision · saved':'Precision · 104 MB'
}
let mode='move',inverse,historyMasks=[]
function brushMode(next){
  comparing(false)
  mode=next
  for(const id of ['move','erase','restore'])$('#'+id).setAttribute('aria-pressed',id===next)
  $('#brushSize').hidden=next==='move'
  canvas.style.cursor=next==='move'?'move':'crosshair'
}
function resetBrush(){
  brushMode('move')
  historyMasks=[]
  $('#undo').disabled=true
  $('#touchup').hidden=!mask||!remove.checked
}
for(const id of ['move','erase','restore'])$('#'+id).onclick=()=>brushMode(id)
function copyMask(source){
  const copy=document.createElement('canvas')
  copy.width=source.width;copy.height=source.height
  copy.getContext('2d',{willReadFrequently:true}).drawImage(source,0,0)
  return copy
}
function rememberMask(){
  if(historyMasks.length>=8)historyMasks.shift()
  historyMasks.push(copyMask(mask))
  $('#undo').disabled=false
}
for(const id of ['trimEdge','recoverEdge'])$('#'+id).onclick=()=>{
  rememberMask()
  shiftEdge(mask,id==='recoverEdge')
  draw()
}
$('#undo').onclick=()=>{
  mask=historyMasks.pop()
  masks[method.value]=mask
  $('#undo').disabled=!historyMasks.length
  draw()
}
function chooseColor(id){ colorId=id
  background={white:'#ffffff',blue:'#438ad9',custom:$('#custom').value}[id]
  for(const button of colors.querySelectorAll('button')) button.setAttribute('aria-pressed',button.id===id)
  colors.querySelector('label').classList.toggle('selected',id==='custom')
}
for(const id of ['white','blue','custom']){
  const select=()=>{chooseColor(id);draw()}
  $('#'+id).onclick=select
  if(id==='custom') $('#custom').oninput=select
}
async function generateMask(id,signal){
  if(id!=='standard'){
    const {matte}=await import('./matting.js')
    const precision=id==='precision'
    return matte(img,face,precision,signal,({stage,source,percent,threads})=>{
      if(stage==='loading'){
        progress.textContent=(precision?'Loading Precision (104 MB)':'Loading Portrait')+'… '+percent+'%'
      }else if(stage==='ready'){
        if(precision&&source!=='memory'){
          storageUnavailable=source==='temporary'
          showPrecisionState(!storageUnavailable)
        }
        progress.textContent=source==='saved'?'Opening saved model…':'Preparing cutout…'
      }else{
        progress.textContent=precision?(threads>1?'Refining edges on multiple cores…':'Refining edges on this device…'):
          'Separating the portrait on this device…'
      }
    })
  }
  const {portraitMask}=await import('./background.js')
  signal.throwIfAborted()
  return portraitMask(img,face)
}
const cancelCutout=$('#cancelCutout')
const restoreBackground=$('#restoreBackground')
restoreBackground.onclick=()=>remove.click()
method.onchange=remove.onchange=async()=>{
  brushMode('move')
  colors.hidden=!remove.checked
  progress.textContent=''
  let message=''
  if(remove.checked&&!masks[method.value]){
    const requested=method.value
    const previous=Object.keys(masks).find(id=>masks[id]===mask)
    const controller=new AbortController()
    const {signal}=controller
    cancelCutout.textContent=previous?'Cancel processing':'Keep original background'
    cancelCutout.hidden=false
    restoreBackground.hidden=true
    cancelCutout.onclick=()=>controller.abort()
    $('#touchup').hidden=true
    $('#saveOriginalPng').hidden=$('#pngHint').hidden=true
    method.disabled=$('#saveJpeg').disabled=$('#skip').disabled=remove.disabled=$('#confirm').disabled=$('#replace').disabled=true
    progress.textContent=requested==='precision'?'Removing background with Precision…':'Loading background removal…'
    try{
      try{
        const generated=await generateMask(requested,signal)
        signal.throwIfAborted()
        masks[requested]=generated
      }catch{
        signal.throwIfAborted()
        method.value=previous??(method.value==='portrait'?'standard':'portrait')
        masks[method.value]??=await generateMask(method.value,signal)
        message=previous?'Could not use that method. Your previous cutout is still here.':
          (requested==='precision'?'Precision was unavailable. Using Portrait instead.':'Switched methods automatically. Check the face and hair.')
      }
    }catch(error){
      if(!signal.aborted)console.warn(error)
      method.value=previous??requested
      remove.checked=!!previous
      colors.hidden=!previous
      message=signal.aborted?(previous?'Processing canceled.':'Original background kept.'):'Could not isolate the person. Try a clearer portrait or keep the original.'
    }finally{
      cancelCutout.hidden=true
      cancelCutout.onclick=null
      method.disabled=$('#saveJpeg').disabled=$('#skip').disabled=remove.disabled=$('#confirm').disabled=$('#replace').disabled=false
    }
  }
  if(remove.checked&&mask!==masks[method.value]){
    mask=masks[method.value]
    resetBrush()
  }
  $('#touchup').hidden=!remove.checked
  progress.textContent=message||(remove.checked&&method.value==='precision'&&storageUnavailable?
    'Precision worked, but this browser could not save the model for next time.':'')
  draw()
}
function draw(){
  restoreBackground.hidden=method.disabled||!masks[method.value]
  const action=remove.checked?'Restore original background':'Reapply cutout'
  if(restoreBackground.textContent!==action)restoreBackground.textContent=action
  $('#saveOriginalPng').hidden=$('#pngHint').hidden=!remove.checked||!mask||method.disabled
  const [iw,ih]=dimensions(),cw=canvas.width,ch=canvas.height
  scale=Math.max(cw/iw,ch/ih)*Number(zoom.value)
  const ppi=Math.round(600/scale)
  $('#resolution').classList.toggle('warning',ppi<300)
  const factor=enhance.checked?2:1
  $('#resolution').textContent=w+' × '+h+' mm · JPEG '+cw*factor+' × '+ch*factor+' px'+(ppi<300?' · Low source detail. Try zooming out.':'')
  const dx=cw/(2*scale),dy=ch/(2*scale)
  cx=clamp(cx,dx,iw-dx);cy=clamp(cy,dy,ih-dy)
  renderCrop(ctx,1)
  compare.hidden=!(enhance.checked||remove.checked&&mask)
  if(compare.hidden)comparing(false)
  if(!$('#comparison').hidden){
    if(original.width!==cw||original.height!==ch){original.width=cw;original.height=ch}
    renderCrop(original.getContext('2d',{willReadFrequently:true}),1,true)
  }
}
function renderCrop(ctx,factor,before=false){
  const [iw,ih]=dimensions(),cw=canvas.width,ch=canvas.height
  ctx.clearRect(0,0,cw*factor,ch*factor)
  ctx.save()
  ctx.scale(factor,factor)
  ctx.translate(cw/2+(iw/2-cx)*scale,ch/2+(ih/2-cy)*scale)
  ctx.rotate(angle*Math.PI/2)
  ctx.scale(scale,scale)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(img,-img.width/2,-img.height/2)
  if(factor===1)inverse=ctx.getTransform().inverse()
  if(!before&&enhance.checked)enhanceDetail(ctx,scale*factor,Number(strength.value))
  if(!before&&remove.checked&&mask){
    ctx.globalCompositeOperation='destination-in'
    ctx.drawImage(mask,-img.width/2,-img.height/2,img.width,img.height)
  }
  ctx.restore()
  ctx.save()
  ctx.globalCompositeOperation='destination-over'
  ctx.fillStyle=!before&&remove.checked&&mask?background:'white'
  ctx.fillRect(0,0,cw*factor,ch*factor)
  ctx.restore()
}
$('#reset').onclick=$('#size').onchange=reset
$('#guideToggle').onchange=()=>{$('#guides').hidden=!$('#guideToggle').checked}
$('#saveOriginalPng').onclick=()=>{
  if(!mask||!remove.checked||method.disabled)return
  const full=document.createElement('canvas')
  full.width=img.naturalWidth
  full.height=img.naturalHeight
  const context=full.getContext('2d',{willReadFrequently:true})
  if(!context){status.textContent='This image is too large for a full-size export on this device.';return}
  // Decode at native size. Resample only the alpha mask, a strip at a time
  // to avoid another full-size copy of a large camera image.
  context.drawImage(img,0,0)
  const strip=document.createElement('canvas')
  strip.width=full.width;strip.height=Math.min(full.height,256)
  const matte=strip.getContext('2d',{willReadFrequently:true})
  matte.imageSmoothingQuality='high'
  matte.globalCompositeOperation='copy'
  for(let y=0;y<full.height;y+=256){
    const height=Math.min(256,full.height-y)
    matte.drawImage(mask,0,-y,full.width,full.height)
    const band=matte.getImageData(0,0,full.width,height)
    const pixels=context.getImageData(0,y,full.width,height)
    for(let j=3;j<band.data.length;j+=4){
      // Suppress faint colour bleed from interpolation at the opaque edge.
      const a=band.data[j]
      if(a<242)pixels.data[j]*=a<=5?0:a/255
    }
    context.putImageData(pixels,0,y)
  }
  context.globalCompositeOperation='destination-over'
  context.fillStyle=background
  context.fillRect(0,0,full.width,full.height)
  full.toBlob(blob=>{
    if(!blob){status.textContent='Could not save the full-size PNG.';return}
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='portrait-background.png'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
  },'image/png')
}
$('#saveJpeg').onclick=()=>{
  const link=document.createElement('a')
  let output=canvas
  if(enhance.checked){
    output=document.createElement('canvas')
    output.width=canvas.width*2
    output.height=canvas.height*2
    renderCrop(output.getContext('2d'),2)
  }
  link.href=output.toDataURL('image/jpeg',.97)
  link.download='portrait-'+w+'x'+h+'mm.jpg'
  link.click()
}
zoom.oninput=draw
$('#rotate').onclick=()=>{
  const oldHeight=dimensions()[1]
  angle=(angle+1)%4
  ;[cx,cy]=[oldHeight-cy,cx]
  draw()
}
let drag
function paint(from,to){
  const bounds=canvas.getBoundingClientRect()
  const k=canvas.width/bounds.width
  const point=e=>inverse.transformPoint({x:(e.clientX-bounds.left)*k,y:(e.clientY-bounds.top)*k})
  const a=point(from),b=point(to),brush=mask.getContext('2d')
  brush.save()
  brush.scale(mask.width/img.width,mask.height/img.height)
  brush.translate(img.width/2,img.height/2)
  brush.globalCompositeOperation=mode==='erase'?'destination-out':'source-over'
  brush.lineWidth=Number($('#brush').value)*k/scale
  brush.lineCap='round'
  brush.beginPath()
  brush.moveTo(a.x,a.y)
  brush.lineTo(b.x+.001,b.y)
  brush.stroke()
  brush.restore()
  draw()
}
canvas.onpointerdown=e=>{
  if(!e.isPrimary)return
  canvas.setPointerCapture(e.pointerId);drag=e
  if(mode!=='move'){
    rememberMask()
    paint(e,e)
  }
}
canvas.onlostpointercapture=()=>drag=null
canvas.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.pointerId)return
  if(mode!=='move'){paint(drag,e);drag=e;return}
  const k=canvas.width/canvas.getBoundingClientRect().width/scale
  cx+=(drag.clientX-e.clientX)*k;cy+=(drag.clientY-e.clientY)*k
  drag=e;draw()
}
canvas.onkeydown=e=>{
  if(!e.key.startsWith('Arrow'))return
  e.preventDefault()
  cx+=((e.key==='ArrowLeft')-(e.key==='ArrowRight'))*10/scale
  cy+=((e.key==='ArrowUp')-(e.key==='ArrowDown'))*10/scale
  draw()
}

$('#confirm').onclick=()=>{
  const person={
    filename,img,face,angle,cx,cy,w,h,masks,method:method.value,colorId,enhanced:enhance.checked,strength:strength.value,
    size:$('#size').value,zoom:zoom.value,custom:$('#custom').value,removed:remove.checked,
    photo:canvas.toDataURL('image/jpeg',.97),
    copies:editing?.copies??(batchSize===1&&!people.length?8:1)
  }
  batchStyle=queue.length&&$('#repeatStyle').checked?
    {size:person.size,custom:person.custom,colorId,removed:person.removed,method:person.method,enhanced:person.enhanced,strength:person.strength}:null
  if(editing){
    people[people.indexOf(editing)]=person
  }else people.push(person)
  advance()
}
function edit(person){
  editing=person
  ;({filename,img,face}=person)
  $('#size').value=person.size
  remove.checked=person.removed
  method.value=person.method
  masks=Object.fromEntries(Object.entries(person.masks).map(([id,m])=>[id,copyMask(m)]))
  mask=masks[method.value]
  resetBrush()
  setDetail(person)
  colors.hidden=!person.removed
  progress.textContent=''
  $('#custom').value=person.custom
  chooseColor(person.colorId)
  reset()
  ;({angle,cx,cy}=person)
  zoom.value=person.zoom
  draw()
  editorTitle()
}
function openLayout(){
  editing=null
  batchStyle=null
  $('#people').replaceChildren(...people.map((p,i)=>{
    const row=$('#person').content.firstElementChild.cloneNode(true)
    row.querySelector('img').src=p.photo
    row.querySelector('b').textContent=p.filename
    row.querySelector('small').textContent=p.w+' × '+p.h+' mm'
    const input=row.querySelector('input')
    input.value=p.copies
    input.setAttribute('aria-label','Copies for '+p.filename)
    const minus=row.querySelector('.minus'),plus=row.querySelector('.plus')
    minus.setAttribute('aria-label','Remove copy of '+p.filename)
    plus.setAttribute('aria-label','Add copy of '+p.filename)
    const change=()=>{
      p.copies=input.value===''?null:Number(input.value)
      minus.disabled=p.copies<=0
    }
    change()
    input.oninput=()=>{change();render()}
    minus.onclick=()=>{input.value=Math.max(0,Math.ceil(p.copies)-1);input.oninput()}
    plus.onclick=()=>{input.value=Math.max(0,Math.floor(p.copies)+1);input.oninput()}
    row.querySelector('.edit').onclick=()=>edit(p)
    row.querySelector('.delete').onclick=()=>{
      people.splice(i,1)
      if(people.length)openLayout()
      else{
        img=mask=null
        $('#sheet').replaceChildren()
        $('#people').replaceChildren()
        pages=[]
        pageIndex=0
        show('home')
      }
    }
    if(i===0){
      input.id='count'
      minus.id='minus'
      plus.id='plus'
      row.querySelector('.edit').id='edit'
    }
    return row
  }))
  $('#fill').hidden=people.length>1
  show('layout')
  render()
  if(firstLayout){
    firstLayout=false
    loadDefaultTemplate()
  }
}
const presets={a4:[210,297],'4x6':[101.6,152.4],'5x7':[127,177.8]}
const paperSelect=$('#paper'),units=$('#units'),dimensionsInputs=[$('#paperWidth'),$('#paperHeight')]
const printStyle=document.createElement('style')
document.head.append(printStyle)
let paper=paperSize(...presets.a4),unitScale=1,orientation='portrait'
const orientations=['portrait','landscape']
const marginKeys=['left','right','top','bottom']
const gapKeys=['horizontal','vertical']
const split=$('#split'),margin=$('#margin'),spacing=$('#spacing')
let autoMargin=true,measurementError=''
function layoutSettings(){
  const settings={}
  measurementError=''
  for(const keys of [marginKeys,gapKeys]){
    for(const key of keys){
      const input=split.checked?$('#'+key):keys===marginKeys?margin:spacing
      if(!input.validity.valid||input.valueAsNumber>558.8){
        measurementError='Use 0 to 558.8 mm, with at most one decimal place.'
        return null
      }
      settings[key]=input.valueAsNumber
    }
  }
  return settings
}
for(const input of document.querySelectorAll('.measures input')){
  input.oninput=()=>{
    if(input===margin||marginKeys.includes(input.id))autoMargin=false
    changePaper()
  }
}
split.onchange=()=>{
  $('#linked').hidden=split.checked
  $('#separate').hidden=!split.checked
  if(split.checked){
    for(const key of marginKeys)$('#'+key).value=margin.value
    for(const key of gapKeys)$('#'+key).value=spacing.value
  }else{
    margin.value=$('#left').value
    spacing.value=$('#horizontal').value
  }
  changePaper()
}
$('#resetLayout').onclick=()=>{
  autoMargin=true
  split.checked=false
  $('#linked').hidden=false
  $('#separate').hidden=true
  spacing.value=2
  changePaper()
}
function changePaper(fromDimensions=false){
  const custom=paperSelect.value==='custom'
  $('#customPaper').hidden=!custom
  const dimensions=custom?dimensionsInputs.map(input=>Math.round(input.valueAsNumber*unitScale*10)/10):presets[paperSelect.value]
  const [width,height]=dimensions
  paper=null
  measurementError=''
  if(dimensions.every(mm=>mm>0&&mm<=558.8)){
    if(fromDimensions&&width!==height)orientation=width>height?'landscape':'portrait'
    const swap=width!==height&&(width>height)!==(orientation==='landscape')
    if(custom&&swap){
      const [x,y]=dimensionsInputs
      const previous=x.value
      x.value=y.value
      y.value=previous
    }
    if(autoMargin){
      margin.value=paperSize(width,height).left
      for(const key of marginKeys)$('#'+key).value=margin.value
    }
    const settings=layoutSettings()
    if(settings)paper=swap?paperSize(height,width,settings):paperSize(width,height,settings)
  }
  pageIndex=0
  render()
}
for(const mode of orientations)$('#'+mode).onclick=()=>{
  orientation=mode
  changePaper()
}
paperSelect.onchange=()=>changePaper()
for(const input of dimensionsInputs)input.oninput=()=>changePaper(true)
units.onchange=()=>{
  const next=units.value==='in'?25.4:1
  for(const input of dimensionsInputs){
    if(input.value)input.value=Number((input.valueAsNumber*unitScale/next).toFixed(4))
  }
  unitScale=next
  changePaper()
}
$('#fill').onclick=()=>{
  const p=people[0],perPage=capacity(p,paper)
  p.copies=Math.max(1,Math.ceil(p.copies/perPage))*perPage
  openLayout()
}
function compareOrientations(enabled){
  const active=people.filter(p=>p.copies>0)
  const uniform=active.every(p=>p.w===active[0].w&&p.h===active[0].h)
  const hint=$('#suggestion')
  hint.classList.remove('recommended')
  hint.textContent=''
  const results=orientations.map(mode=>{
    const button=$('#'+mode)
    const selected=mode===orientation
    button.setAttribute('aria-pressed',String(selected))
    const label=button.querySelector('small')
    label.textContent=''
    if(!enabled)return null
    const sheet=selected?paper:paperSize(paper.height,paper.width,paper)
    const fits=active.every(p=>capacity(p,sheet)>0)
    const count=uniform?capacity(active[0],sheet):null
    const pageCount=!fits?Infinity:selected?pages.length:uniform?
      Math.ceil(active.reduce((sum,p)=>sum+p.copies,0)/count):pack(people,sheet).length
    label.textContent=!fits?'Does not fit':uniform?count+' per page':pageCount+(pageCount===1?' page':' pages')
    return {name:button.querySelector('span').textContent,count,pageCount}
  })
  if(!enabled)return
  const [a,b]=results
  if(!isFinite(a.pageCount)&&!isFinite(b.pageCount))return
  const difference=a.pageCount-b.pageCount
  const advantage=difference||(uniform?b.count-a.count:0)
  if(!advantage){
    hint.textContent=paper.width===paper.height?'Square paper has the same layout either way.':
      uniform?'Both orientations fit the same number per page.':'Both orientations use the same number of pages.'
    return
  }
  const best=advantage<0?a:b
  const saved=Math.abs(difference)
  hint.classList.add('recommended')
  hint.textContent=!isFinite(saved)?'Only '+best.name+' fits all selected photo sizes.':
    saved?best.name+' saves '+saved+(saved===1?' sheet.':' sheets.'):
    best.name+' fits '+Math.abs(a.count-b.count)+' more per page. Both use '+best.pageCount+(best.pageCount===1?' sheet.':' sheets.')
}
function render(){
  const valid=people.every(p=>Number.isSafeInteger(p.copies)&&p.copies>=0)
  const total=people.reduce((sum,p)=>sum+p.copies,0)
  // Bound memory and rendering time for accidental large number inputs.
  const tooMany=total>10000
  const oversized=paper&&people.find(p=>p.copies>0&&!capacity(p,paper))
  pages=paper&&valid&&!tooMany&&!oversized?pack(people,paper):[]
  compareOrientations(paper&&valid&&!tooMany&&total>0)
  const ready=pages.length>0
  $('#saveTemplate').disabled=!paper||!!oversized||!capacity(people[0],paper)&&total===0
  const perPage=paper?capacity(people[0],paper):0
  const sizeText=paper?paper.width+' × '+paper.height+' mm':''
  $('#sheet').hidden=!paper
  if(paper){
    $('#sheet').style.setProperty('--ratio',paper.width/paper.height)
    printStyle.textContent='@page {size: '+paper.width+'mm '+paper.height+'mm; margin:0}'
    $('#printPages').style.setProperty('--print-height',paper.height+'mm')
  }
  const nearEdge=paper&&marginKeys.some(key=>paper[key]<3)
  $('#printHint').textContent=paper?'Print at 100% on '+sizeText+' paper'+(paper.width===paper.height?'':' in '+orientation)+'. Do not add extra printer margins.'+
    (nearEdge?' Check that your printer supports printing near the edges.':''):''
  $('#fill').hidden=people.length!==1||!perPage
  $('#fill').textContent=pages.length>1?'Fill last page':'Fill sheet ('+perPage+' copies)'
  $('#fill').disabled=!valid||tooMany||(total>0&&total%perPage===0)
  $('#print').disabled=$('#pdf').disabled=$('#word').disabled=!ready
  $('#summary').classList.toggle('warning',!ready)
  $('#summary').textContent=measurementError||(!paper?'Enter positive dimensions up to 558.8 mm (22 inches) per side.':
    oversized?'A '+oversized.w+' × '+oversized.h+' mm photo won’t fit. Reduce margins or change paper size.':
    !valid?'Enter whole numbers of zero or more.':
    tooMany?'Choose up to 10,000 copies per document.':
    !total?'Choose at least one copy.':
    total+(total===1?' photo':' photos')+' on '+pages.length+' '+(pages.length===1?'page':'pages')+' · '+sizeText)
  previewPage(pageIndex)
}
$('#prev').onclick=()=>previewPage(pageIndex-1)
$('#next').onclick=()=>previewPage(pageIndex+1)
function previewPage(index){
  pageIndex=Math.max(0,Math.min(index,pages.length-1))
  const current=pages[pageIndex]??[]
  const uniform=current.length&&people.every(p=>!p.copies||(p.w===current[0].w&&p.h===current[0].h))
  $('#layoutInfo').classList.toggle('warning',!current.length)
  $('#layoutInfo').textContent=!current.length?$('#summary').textContent:
    uniform?current.length+' of '+capacity(current[0],paper)+' spots used on this page':
    current.length+' photos on this page · '+pages.length+' '+(pages.length===1?'page':'pages')+' total'
  $('#pager').hidden=pages.length<2
  $('#prev').disabled=pageIndex===0
  $('#next').disabled=pageIndex>=pages.length-1
  $('#pageNumber').textContent='Page '+(pageIndex+1)+' of '+pages.length
  $('#pageCopies').textContent=current.length+(current.length===1?' photo':' photos')
  $('#sheet').replaceChildren(...current.map(({x,y,w,h,photo,filename})=>{
    const piece=new Image()
    piece.alt=filename
    piece.src=photo
    Object.assign(piece.style,{left:x/paper.width*100+'%',top:y/paper.height*100+'%',width:w/paper.width*100+'%',height:h/paper.height*100+'%'})
    return piece
  }))
}
const cutLines=$('#cutLines')
function updateCutLines(){
  $('#sheet').classList.toggle('with-lines',cutLines.checked)
  $('#cutFormats').hidden=!cutLines.checked
}
cutLines.onchange=updateCutLines
updateCutLines()
let firstLayout=true
const loadDefaultTemplate=setupTemplates(()=>{
  // Persist only print settings. Images, file names and quantities stay in memory.
  return {
    paper:paperSelect.value,orientation,width:paper.width,height:paper.height,
    units:paperSelect.value==='custom'?units.value:'mm',
    split:split.checked,autoMargin,settings:layoutSettings(),
    lines:cutLines.checked,print:$('#cut-print').checked,
    pdf:$('#cut-pdf').checked,word:$('#cut-word').checked
  }
},t=>{
  paperSelect.value=t.paper
  orientation=t.orientation
  if(t.paper==='custom'){
    units.value=t.units
    unitScale=t.units==='in'?25.4:1
    dimensionsInputs[0].value=Number((t.width/unitScale).toFixed(4))
    dimensionsInputs[1].value=Number((t.height/unitScale).toFixed(4))
  }
  autoMargin=t.autoMargin
  split.checked=t.split
  $('#linked').hidden=t.split
  $('#separate').hidden=!t.split
  margin.value=t.settings.left
  spacing.value=t.settings.horizontal
  for(const key of [...marginKeys,...gapKeys])$('#'+key).value=t.settings[key]
  cutLines.checked=t.lines
  for(const format of ['print','pdf','word'])$('#cut-'+format).checked=t[format]
  updateCutLines()
  changePaper()
})
const printPages=$('#printPages')
function preparePrint(){
  if(!pages.length||$('#layout').hidden||printPages.childElementCount)return
  printPages.classList.toggle('with-lines',cutLines.checked&&$('#cut-print').checked)
  for(const page of pages){
    const sheet=document.createElement('div')
    for(const {photo,x,y,w,h} of page){
      const image=new Image()
      image.src=photo
      image.alt=''
      // Lay out at 20 units/mm, then transform to CSS print units. This avoids
      // browser rounding of each individual edge to a whole CSS pixel.
      image.width=Math.round(w*20)
      image.height=Math.round(h*20)
      image.style.transform='translate('+x+'mm,'+y+'mm) scale('+(96/25.4/20)+')'
      sheet.append(image)
    }
    printPages.append(sheet)
  }
}
window.addEventListener('beforeprint',preparePrint)
window.addEventListener('afterprint',()=>printPages.replaceChildren())
$('#print').onclick=async()=>{
  const main=$('main')
  main.inert=true
  try{
    preparePrint()
    await Promise.all(Array.from(printPages.querySelectorAll('img'),image=>image.decode()))
    window.print()
  }catch(error){
    printPages.replaceChildren()
    console.error(error)
    status.textContent='Could not prepare the photos for printing. Please try again.'
  }finally{
    main.inert=false
  }
}
for(const format of ['pdf','word']) $('#'+format).onclick=async()=>{
  const layout=pages,selectedPaper=paper
  const includeLines=cutLines.checked&&$('#cut-'+format).checked
  status.textContent='Preparing download…'
  try{
    const exporter=await import('./export.js')
    await exporter[format](layout,includeLines,selectedPaper)
    status.textContent=''
  }catch(error){console.error(error);status.textContent='Download failed. Please try again.'}
}





