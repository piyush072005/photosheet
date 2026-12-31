import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm'
import {modelWeights} from './model-cache.js'

// One session per active method. Terminating the worker also cancels long
// inference and releases its WebAssembly heap.
let session
self.onmessage=async({data:{w,h,values,model,precision,paths,useThreads}})=>{
  let input,output,loaded=false
  const threads=precision&&useThreads&&self.crossOriginIsolated?
    Math.min(6,Math.max(1,Math.floor((navigator.hardwareConcurrency||2)/2))):1
  try{
    if(!session){
      env.wasm.numThreads=threads
      env.wasm.wasmPaths=paths
      const bytes=await modelWeights(model,message=>postMessage(message))
      loaded=true
      const options={executionProviders:['wasm']}
      // The 768 px network was already optimized during conversion.
      if(precision)Object.assign(options,{graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false})
      session=await InferenceSession.create(bytes,options)
    }else postMessage({stage:'ready',source:'memory'})
    postMessage({stage:'running',threads})
    input=new Tensor('float32',values,[1,3,h,w])
    const result=await session.run({[session.inputNames[0]]:input})
    output=result[session.outputNames[0]]
    const alpha=output.data.slice()
    if(alpha.length!==w*h)throw Error('Unexpected matte dimensions')
    if(precision){
      for(let i=0;i<alpha.length;i++)alpha[i]=1/(1+Math.exp(-alpha[i]))
    }
    postMessage({alpha},[alpha.buffer])
  }catch(error){
    // Restart on a single thread if the browser couldn't start the pool.
    if(threads>1&&(loaded||session)&&values.byteLength){
      postMessage({retry:values},[values.buffer])
    }else postMessage({error:error.message||'Could not run background removal'})
  }finally{
    input?.dispose()
    output?.dispose()
  }
}
