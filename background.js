import { ImageSegmenter } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

let segmenter
export async function portraitMask(image){
  segmenter ??= await ImageSegmenter.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
    baseOptions:{modelAssetPath:new URL('portrait.tflite',document.baseURI).href,delegate:'CPU'},
    runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
  })
  const canvas=document.createElement('canvas')
  const k=Math.min(1,1024/Math.max(image.width,image.height))
  const w=canvas.width=Math.max(1,Math.round(image.width*k))
  const h=canvas.height=Math.max(1,Math.round(image.height*k))
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0,w,h)
  const result=segmenter.segment(canvas)
  try{
    const [bg,hair,,face,clothes]=result.confidenceMasks.map(m=>m.getAsFloat32Array())
    const pixels=ctx.getImageData(0,0,w,h)
    const luma=new Float32Array(w*h),alpha=new Float32Array(w*h)
    // Suppress clothing false positives above visible hair, while keeping
    // actual clothing below the forehead and portraits without visible hair.
    const firstRow=channel=>{
      for(let y=0;y<h;y++){
        let hits=0
        for(let x=0;x<w;x++)if(channel[y*w+x]>.55)hits++
        if(hits>w*.04)return y
      }
      return h
    }
    const forehead=firstRow(face),crown=firstRow(hair)
    const clean=forehead<h&&forehead-crown>h*.045
    let foreground=0
    for(let i=0;i<w*h;i++){
      const j=i*4
      luma[i]=(pixels.data[j]*.299+pixels.data[j+1]*.587+pixels.data[j+2]*.114)/255
      const fade=clean?Math.max(0,Math.min(1,(forehead-i/w)/(.04*h))):0
      const score=1-bg[i]-fade*clothes[i]
      alpha[i]=Math.max(0,Math.min(1,(score-.26)/.51))
      if(score>.5)foreground++
    }
    if(foreground<w*h*.005)throw Error('No portrait detected')
    clearSpecks(alpha,w,h)
    refineEdges(alpha,luma,w,h)
    for(let i=0;i<w*h;i++){
      const t=Math.max(0,Math.min(1,(alpha[i]-.1)/.8))
      pixels.data[i*4+3]=255*t*t*(3-2*t)
    }
    ctx.putImageData(pixels,0,0)
    return canvas
  }finally{result.close()}
}

function clearSpecks(alpha,w,h){
  const visited=new Uint8Array(alpha.length),queue=new Int32Array(alpha.length)
  function visit(i){
    if(!visited[i]&&alpha[i]>.04){visited[i]=1;queue[end++]=i}
  }
  let end
  for(let start=0;start<alpha.length;start++){
    if(visited[start]||alpha[start]<=.04)continue
    end=0
    visit(start)
    for(let j=0;j<end;j++){
      const i=queue[j]
      if(i%w)visit(i-1)
      if(i%w<w-1)visit(i+1)
      if(i>=w)visit(i-w)
      if(i<w*(h-1))visit(i+w)
    }
    if(end<alpha.length*.002)for(let j=0;j<end;j++)alpha[queue[j]]=0
  }
}

// A guided filter aligns the soft model boundary to local image contrast.
// Integral sums keep the work linear in the number of pixels.
function refineEdges(mask,luma,w,h){
  const radius=Math.max(2,Math.round(Math.max(w,h)/125))
  const stride=w+1,integral=new Float64Array(stride*(h+1))
  function average(a,b){
    for(let y=0;y<h;y++){
      let sum=0
      for(let x=0;x<w;x++){
        const i=y*w+x,j=y*stride+x+1
        sum+=a[i]*(b?b[i]:1)
        integral[j+stride]=sum+integral[j]
      }
    }
    const out=new Float32Array(w*h)
    for(let y=0;y<h;y++){
      const top=Math.max(0,y-radius),bottom=Math.min(h,y+radius+1)
      for(let x=0;x<w;x++){
        const left=Math.max(0,x-radius),right=Math.min(w,x+radius+1)
        out[y*w+x]=(integral[bottom*stride+right]-integral[bottom*stride+left]
          -integral[top*stride+right]+integral[top*stride+left])/((right-left)*(bottom-top))
      }
    }
    return out
  }
  const mean=average(luma),local=average(mask),a=average(luma,mask),b=average(luma,luma)
  for(let i=0;i<mask.length;i++){
    a[i]=(a[i]-mean[i]*local[i])/(b[i]-mean[i]*mean[i]+.002)
    b[i]=local[i]-a[i]*mean[i]
  }
  const slope=average(a),offset=average(b)
  for(let i=0;i<mask.length;i++)mask[i]=slope[i]*luma[i]+offset[i]
}
