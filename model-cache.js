// Keep only public, immutable weights. Model IDs stay stable across page
// refreshes, release query strings, and changes to the application's bundles.
const cacheName='photosheet-models-v1'
const models={
  'birefnet-768.onnx':{
    size:104329641,
    digest:'120ac2a3a0830a7156b5a3074d07000e0220def3b9ca68d55626b6c90a5e9b61'
  },
  'modnet.onnx':{
    size:25888640,
    digest:'07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9'
  }
}

export async function precisionSaved(){
  const name='birefnet-768.onnx'
  try{
    const response=await caches.match(new URL(name,document.baseURI),{cacheName})
    if(!response)return false
    await response.body?.cancel()
    return response.headers.get('X-Model-Revision')===models[name].digest
  }catch{return false}
}

async function valid(bytes,{size,digest}){
  if(bytes.byteLength!==size)return false
  if(!globalThis.crypto?.subtle)return true
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')===digest
}

async function download(url,metadata,notify,refresh){
  // The browser may still have a usable HTTP response from the older app.
  const response=await fetch(url,{cache:refresh?'reload':'force-cache'})
  if(!response.ok)throw Error('Model download failed')
  const bytes=new Uint8Array(metadata.size)
  const reader=response.body?.getReader()
  if(!reader)return new Uint8Array(await response.arrayBuffer())
  let loaded=0,last=-1
  while(true){
    const {done,value}=await reader.read()
    if(done)break
    if(loaded+value.length>bytes.length){
      await reader.cancel()
      throw Error('Unexpected model size')
    }
    bytes.set(value,loaded)
    loaded+=value.length
    const percent=Math.floor(100*loaded/bytes.length)
    if(percent!==last)notify({stage:'loading',percent})
    last=percent
  }
  return bytes.subarray(0,loaded)
}

export async function modelWeights(url,notify){
  const metadata=models[new URL(url).pathname.split('/').pop()]
  if(!metadata)throw Error('Unknown model')
  async function readOrDownload(){
    let cache
    try{
      cache=await caches.open(cacheName)
      const saved=await cache.match(url)
      if(saved){
        const bytes=new Uint8Array(await saved.arrayBuffer())
        if(await valid(bytes,metadata)){
          notify({stage:'ready',source:'saved'})
          return bytes
        }
        await cache.delete(url)
      }
    }catch{
      // Private browsing and storage policies can disable Cache Storage.
    }
    let bytes=await download(url,metadata,notify,false)
    if(!await valid(bytes,metadata)){
      // An HTTP cache may contain an older revision at the same address.
      bytes=await download(url,metadata,notify,true)
      if(!await valid(bytes,metadata))throw Error('Could not verify model data')
    }
    let source='temporary'
    if(cache){
      try{
        await cache.put(url,new Response(bytes,{headers:{
          'Content-Type':'application/octet-stream','X-Model-Revision':metadata.digest
        }}))
        source='installed'
      }catch{
        // The model can still run if storage is full.
      }
    }
    notify({stage:'ready',source})
    return bytes
  }
  // Across tabs, check again after obtaining the lock. Only the first tab
  // needs to fetch the model, even on simultaneous first use.
  let acquired=false
  try{
    if(navigator.locks){
      return await navigator.locks.request(cacheName+':'+url,()=>{
        acquired=true
        return readOrDownload()
      })
    }
  }catch(error){
    if(acquired)throw error
  }
  return readOrDownload()
}
