import {clearSpecks,finishMask,protectFace} from './mask.js'
import mjs from './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import wasm from './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'

const asset=path=>new URL(path,document.baseURI).href
const paths={mjs:asset(mjs),wasm:asset(wasm)}
let worker,activeModel,idleTimer
let useThreads=self.crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'
function release(){
  worker?.terminate()
  worker=null
}
function infer(w,h,values,precision,signal,progress){
  signal?.throwIfAborted()
  clearTimeout(idleTimer)
  const model=asset(precision?'birefnet-768.onnx':'modnet.onnx')
  if(activeModel!==model)release()
  worker??=new Worker(new URL('./matte-worker.js',import.meta.url),{type:'module'})
  activeModel=model
  return new Promise((resolve,reject)=>{
    const finish=(error,alpha)=>{
      worker.onmessage=worker.onerror=worker.onmessageerror=null
      signal?.removeEventListener('abort',cancel)
      if(error){release();reject(error)}
      else{
        idleTimer=setTimeout(release,180000)
        resolve(alpha)
      }
    }
    const cancel=()=>finish(signal.reason)
    signal?.addEventListener('abort',cancel,{once:true})
    worker.onerror=worker.onmessageerror=()=>finish(Error('Background worker unavailable'))
    worker.onmessage=({data})=>{
      if(data.retry){
        useThreads=false
        release()
        signal?.removeEventListener('abort',cancel)
        resolve(infer(w,h,data.retry,precision,signal,progress))
      }else if(data.stage)progress?.(data)
      else finish(data.error?Error(data.error):null,data.alpha)
    }
    worker.postMessage({w,h,values,model,precision,paths,useThreads},[values.buffer])
  })
}

export async function matte(image,face,precision=false,signal,progress){
  // MODNet has a dynamic stride-aligned input. BiRefNet takes a fixed square
  // and returns logits. Map only its mask back to the photo aspect ratio.
  // Avoid enlarging JPEG blocks into features that look like holes in hair.
  const short=Math.min(image.width,image.height)
  const ratio=Math.min(Math.max(224/short,1.25),512/short,832/Math.max(image.width,image.height))
  const aligned=n=>precision?768:Math.max(64,Math.round(n*ratio/32)*32)
  const canvas=document.createElement('canvas')
  const w=canvas.width=aligned(image.width),h=canvas.height=aligned(image.height)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  ctx.fillStyle='white'
  ctx.fillRect(0,0,w,h)
  ctx.drawImage(image,0,0,w,h)
  const data=ctx.getImageData(0,0,w,h)
  const size=w*h,values=new Float32Array(3*size)
  const mean=[.485,.456,.406],std=[.229,.224,.225]
  for(let i=0;i<size;i++){
    for(let c=0;c<3;c++){
      const v=data.data[4*i+c]
      values[c*size+i]=precision?(v/255-mean[c])/std[c]:v/127.5-1
    }
  }
  const alpha=await infer(w,h,values,precision,signal,progress)
  // Only suppress faint detached haze away from confident foreground.
  // Keep partial coverage right next to hairs and other fine edges.
  const near=precision?null:new Uint8Array(size)
  if(near){
    for(let i=0;i<size;i++){
      if(alpha[i]<.6)continue
      const x=i%w,y=Math.floor(i/w)
      for(let row=Math.max(0,y-3);row<=Math.min(h-1,y+3);row++)
        near.fill(1,row*w+Math.max(0,x-3),row*w+Math.min(w,x+4))
    }
  }
  const backdrop=flatBackground(data.data,alpha)
  let area=0
  for(let i=0;i<size;i++){
    let a=alpha[i]
    if(near&&!near[i])a*=Math.max(0,Math.min(1,(a-.18)/.32))
    if(backdrop&&a<.9){
      const distance=Math.hypot(data.data[4*i]-backdrop[0],data.data[4*i+1]-backdrop[1],data.data[4*i+2]-backdrop[2])
      a*=Math.max(0,Math.min(1,(distance-8)/32))
    }
    if(a>.5)area++
    alpha[i]=a
  }
  if(area<size*.005||area>size*.999)throw Error('Unreliable portrait mask')
  clearSpecks(alpha,w,h,precision ? .002 : .008)
  protectFace(alpha,w,h,image,face)
  return finishMask(image,alpha,w,h)
}

// Only apply colour-based fringe cleanup when the background is nearly uniform.
function flatBackground(rgb,alpha){
  const samples=[[],[],[]]
  for(let i=0;i<alpha.length;i+=47){
    if(alpha[i]>.02)continue
    for(let c=0;c<3;c++)samples[c].push(rgb[4*i+c])
  }
  if(samples[0].length<100)return null
  for(const channel of samples){
    channel.sort((a,b)=>a-b)
    if(channel[Math.floor(channel.length*.85)]-channel[Math.floor(channel.length*.15)]>18)return null
  }
  return samples.map(c=>c[Math.floor(c.length/2)])
}

