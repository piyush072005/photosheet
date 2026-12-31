import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm'

// A worker owns one session at a time. Terminating it also cancels a long
// inference and releases its WebAssembly heap on memory-constrained devices.
let session
async function weights(url){
  const response=await fetch(url)
  if(!response.ok)throw Error('Model download failed')
  const size=Number(response.headers.get('Content-Length'))
  if(!response.body||!size||response.headers.has('Content-Encoding'))return response.arrayBuffer()
  const bytes=new Uint8Array(size),reader=response.body.getReader()
  let loaded=0,last=-1
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    bytes.set(value,loaded)
    loaded+=value.length
    const percent=Math.floor(100*loaded/size)
    if(percent!==last)postMessage({percent})
    last=percent
  }
  if(loaded!==size)throw Error('Incomplete model download')
  return bytes
}

self.onmessage=async({data:{w,h,values,model,precision,paths}})=>{
  let input,output
  try{
    if(!session){
      env.wasm.numThreads=1
      env.wasm.wasmPaths=paths
      const bytes=await weights(model)
      postMessage({percent:100})
      const options={executionProviders:['wasm']}
      // The 768 px network is already optimized. Avoid a second graph rewrite
      // and large persistent scratch buffers on phones.
      if(precision)Object.assign(options,{graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false})
      session=await InferenceSession.create(bytes,options)
    }else postMessage({percent:100})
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
    postMessage({error:error.message||'Could not run background removal'})
  }finally{
    input?.dispose()
    output?.dispose()
  }
}
