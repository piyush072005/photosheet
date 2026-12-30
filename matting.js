import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm'
import {clearSpecks} from './mask.js'
import mjs from './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import wasm from './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'

// Serve the runtime and weights from this site. Never send pixels over the network.
env.wasm.numThreads=1
env.wasm.wasmPaths={mjs:new URL(mjs,document.baseURI).href,wasm:new URL(wasm,document.baseURI).href}
let session
export async function matte(image,face){
  session??=await InferenceSession.create(new URL('modnet.onnx',document.baseURI).href,{executionProviders:['wasm']})
  // Preserve aspect ratio and align to the model's downsampling stride.
  const ratio=Math.min(512/Math.min(image.width,image.height),832/Math.max(image.width,image.height))
  const aligned=n=>Math.max(64,Math.round(n*ratio/32)*32)
  const canvas=document.createElement('canvas')
  const w=canvas.width=aligned(image.width),h=canvas.height=aligned(image.height)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  ctx.fillStyle='white'
  ctx.fillRect(0,0,w,h)
  ctx.drawImage(image,0,0,w,h)
  const data=ctx.getImageData(0,0,w,h)
  const size=w*h,values=new Float32Array(3*size)
  for(let i=0;i<size;i++){
    for(let c=0;c<3;c++)values[c*size+i]=data.data[4*i+c]/127.5-1
  }
  const input=new Tensor('float32',values,[1,3,h,w])
  const result=await session.run({[session.inputNames[0]]:input})
  const output=result[session.outputNames[0]]
  const alpha=output.data
  if(alpha.length!==size)throw Error('Unexpected matte dimensions')
  // Only suppress faint detached haze away from confident foreground.
  // Keep partial coverage right next to hairs and other fine edges.
  const near=new Uint8Array(size)
  for(let i=0;i<size;i++){
    if(alpha[i]<.6)continue
    const x=i%w,y=Math.floor(i/w)
    for(let row=Math.max(0,y-3);row<=Math.min(h-1,y+3);row++)
      near.fill(1,row*w+Math.max(0,x-3),row*w+Math.min(w,x+4))
  }
  const backdrop=flatBackground(data.data,alpha)
  let area=0,core=0,covered=0
  for(let i=0;i<size;i++){
    let a=alpha[i]
    if(!near[i])a*=Math.max(0,Math.min(1,(a-.38)/.22))
    if(backdrop&&a<.97){
      const distance=Math.hypot(data.data[4*i]-backdrop[0],data.data[4*i+1]-backdrop[1],data.data[4*i+2]-backdrop[2])
      a*=Math.max(0,Math.min(1,(distance-12)/55))
    }
    if(face){
      const [x,y,bw,bh]=face
      const dx=((i%w+.5)*image.width/w-x)/bw-.5
      const dy=((Math.floor(i/w)+.5)*image.height/h-y)/bh-.5
      const distance=dx*dx+dy*dy
      if(distance<.09){
        core++
        covered+=alpha[i]
        a=Math.max(a,Math.min(1,(.09-distance)/.03))
      }
    }
    if(a>.5)area++
    alpha[i]=a
  }
  clearSpecks(alpha,w,h,.008)
  for(let i=0;i<size;i++){
    const a=alpha[i]
    data.data[i*4+3]=a>=.9?255:a<=.03?0:Math.round(255*a)
  }
  input.dispose()
  output.dispose()
  if(area<size*.005||covered<core*.88)throw Error('Unreliable portrait mask')
  ctx.putImageData(data,0,0)
  return canvas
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

