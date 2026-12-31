import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {chromium} from 'playwright'
import {preview} from 'vite'

// A fresh, disposable Chrome profile lets us verify disk persistence across
// browser restarts, independently of the normal HTTP cache.
const server=process.argv[2]?null:await preview({preview:{host:'127.0.0.1',port:4196,strictPort:true}})
const url=new URL(process.argv[2]||'http://127.0.0.1:4196/')
const model=new URL('birefnet-768.onnx',url).href
const profile=await mkdtemp(join(tmpdir(),'photosheet-precision-'))
let context,requests=0
async function launch(){
  context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true})
  context.setDefaultTimeout(180000)
  await context.route('**/*.onnx',route=>{
    const current=route.request().url()
    console.log('Model request:',current)
    requests++
    return current===model&&requests===1?route.continue():route.abort()
  })
}
async function sample(page,first=false){
  page.on('pageerror',error=>console.error(error.message))
  await page.goto(url.href)
  await page.click('#trySample')
  await page.waitForSelector('#editor')
  if(!first)await page.waitForFunction(()=>document.querySelector('option[value=precision]').textContent.includes('saved'))
  await page.selectOption('#cutoutModel','precision')
  await page.evaluate(()=>{
    const el=document.getElementById('progress')
    window.phases=[]
    new MutationObserver(()=>{if(!el.textContent.includes('%'))phases.push(el.textContent)}).observe(el,{childList:true})
  })
}
async function result(page,start){
  await page.waitForSelector('#remove:enabled')
  assert.ok(await page.isChecked('#remove'),await page.innerText('#progress'))
  assert.equal(await page.inputValue('#cutoutModel'),'precision')
  const phases=await page.evaluate(()=>window.phases)
  const isolated=await page.evaluate(()=>crossOriginIsolated)
  console.log({ms:Date.now()-start,isolated,phases})
  if(isolated&&await page.evaluate(()=>navigator.hardwareConcurrency>=4)){
    assert.ok(phases.some(t=>t.includes('multiple cores')))
  }
  const download=page.waitForEvent('download')
  await page.click('#saveOriginalPng')
  return readFile(await (await download).path())
}
try{
  await launch()
  const first=context.pages()[0],second=await context.newPage()
  await Promise.all([sample(first,true),sample(second,true)])
  await first.evaluate(async()=>{await navigator.serviceWorker.ready})
  const start=Date.now()
  await Promise.all([first.check('#remove'),second.check('#remove')])
  await second.waitForFunction(()=>document.querySelector('option[value=precision]').textContent.includes('saved'))
  await second.click('#cancelCutout')
  await second.close()
  const baseline=await result(first,start)
  assert.equal(requests,1)
  await sample(first)
  assert.ok(await first.evaluate(()=>crossOriginIsolated),'Isolation should be active after navigation')
  await first.check('#remove')
  await first.waitForFunction(()=>phases.includes('Opening saved model…'))
  await first.click('#cancelCutout')
  assert.equal(requests,1)
  await context.close()
  await launch()
  url.searchParams.set('reopened','1')
  const reopened=context.pages()[0]
  await sample(reopened)
  const again=Date.now()
  await reopened.check('#remove')
  const persisted=await result(reopened,again)
  assert.equal(requests,1)
  assert.ok(persisted.equals(baseline),'Restart should preserve the cutout')
  console.log('One model request across two tabs, a reload and a Chrome restart. Identical PNGs.')
}finally{
  await context?.close()
  await server?.close()
  if(dirname(profile)===tmpdir()&&profile.startsWith(join(tmpdir(),'photosheet-precision-'))){
    await rm(profile,{recursive:true,force:true,maxRetries:4})
  }
}
