import { ImageSegmenter } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
const modelAssetPath=new URL('selfie_segmenter.tflite',document.baseURI).href

let segmenter
export async function portraitMask(image){
  segmenter ??= await ImageSegmenter.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
    baseOptions:{modelAssetPath,delegate:'CPU'},
    runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
  })
  // Bound the mask cost independently of the full-resolution print image.
  const canvas=document.createElement('canvas')
  const k=Math.min(1,1024/Math.max(image.width,image.height))
  canvas.width=Math.round(image.width*k)
  canvas.height=Math.round(image.height*k)
  const ctx=canvas.getContext('2d')
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  const result=segmenter.segment(canvas)
  try{
    const scores=result.confidenceMasks[0].getAsFloat32Array()
    const pixels=ctx.createImageData(canvas.width,canvas.height)
    let foreground=0
    for(let i=0;i<scores.length;i++){
      const t=Math.min(1,Math.max(0,(scores[i]-.18)/.64))
      pixels.data[i*4+3]=255*t*t*(3-2*t)
      if(t>.5)foreground++
    }
    if(foreground<scores.length*.005)throw Error('No portrait detected')
    ctx.putImageData(pixels,0,0)
    return canvas
  }finally{result.close()}
}

