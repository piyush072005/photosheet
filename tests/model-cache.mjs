import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {modelWeights} from '../model-cache.js'

// Exercise the shared loader with the smaller ONNX file to limit test RAM.
const model=await readFile(new URL('../public/modnet.onnx',import.meta.url))
const url='https://example.test/photosheet/modnet.onnx'

test('replace corrupt data and reuse the verified response',async t=>{
  const broken=Buffer.from(model)
  broken[0]^=1
  let stored=new Response(broken),fetches=0
  const store={
    match:async()=>stored,
    delete:async()=>{stored=null},
    put:async(key,response)=>{assert.equal(key,url);stored=response}
  }
  globalThis.caches={open:async()=>store}
  t.mock.method(globalThis,'fetch',async()=>{fetches++;return new Response(model)})
  const sources=[]
  const notify=event=>{if(event.source)sources.push(event.source)}
  await modelWeights(url,notify)
  const bytes=await modelWeights(url,notify)
  assert.equal(bytes[0],model[0])
  assert.equal(fetches,1)
  assert.deepEqual(sources,['installed','saved'])
})

test('storage failure leaves the verified model usable',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(model))
  const blocked=async()=>{throw new Error('Storage unavailable')}
  for(const open of [blocked,async()=>({match:async()=>null,put:blocked})]){
    globalThis.caches={open}
    let state
    const bytes=await modelWeights(url,event=>{state=event})
    assert.equal(bytes.length,model.length)
    assert.equal(state.source,'temporary')
  }
})

test('never save or run an incomplete response',async t=>{
  let saved=false
  globalThis.caches={open:async()=>({match:async()=>null,put:async()=>{saved=true}})}
  t.mock.method(globalThis,'fetch',async()=>new Response(model.subarray(0,100)))
  await assert.rejects(modelWeights(url,()=>{}),/verify model/)
  assert.equal(saved,false)
})
