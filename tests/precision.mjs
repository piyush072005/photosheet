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
  await page.evaluate(()=>{
    const el=document.getElementById('progress')
    window.phases=[]
    new MutationObserver(()=>{if(!el.textContent.includes('%'))phases.push(el.textContent)}).observe(el,{childList:true})
  })
  await page.click('#trySample')
  await page.waitForSelector('#editor')
  assert.ok(await page.isChecked('#remove'))
  assert.equal(await page.inputValue('#cutoutModel'),'precision')
  if(!first)assert.match(await page.innerText('#cutoutModel option:checked'),/saved/)
}
const corner=page=>page.locator('#result').evaluate(c=>Array.from(c.getContext('2d').getImageData(10,10,1,1).data))
// Chrome can round scaled preview pixels differently on a second draw.
const assertOriginal=async(page,expected)=>{
  const actual=await corner(page)
  assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<=2),'Original background should be visible')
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
  const start=Date.now()
  await Promise.all([sample(first,true),sample(second,true)])
  await first.evaluate(async()=>{await navigator.serviceWorker.ready})
  const original=await corner(first)
  assert.ok(await first.isDisabled('#confirm'))
  await second.waitForFunction(()=>document.querySelector('option[value=precision]').textContent.includes('saved'))
  await second.click('#cancelCutout')
  await second.waitForSelector('#remove:enabled')
  assert.equal(await second.isChecked('#remove'),false)
  await assertOriginal(second,original)
  await second.close()
  const baseline=await result(first,start)
  assert.deepEqual(await corner(first),[255,255,255,255])
  assert.notDeepEqual(await corner(first),original)
  await first.click('#blue')
  await first.click('#restoreBackground')
  assert.equal(await first.isChecked('#remove'),false)
  await assertOriginal(first,original)
  assert.ok(await first.isHidden('#touchup'))
  await first.click('#restoreBackground')
  assert.ok(await first.isChecked('#remove'))
  assert.deepEqual(await corner(first),[67,138,217,255])
  assert.ok(await first.isEnabled('#confirm'))
  assert.equal(requests,1)
  // New uploads should pick up the saved model even before a reload.
  await first.click('#confirm')
  await first.waitForSelector('#layout')
  const buffer=await readFile(new URL('../public/sample.png',import.meta.url))
  await first.setInputFiles('#file',['One.png','Two.png','Three.png'].map(name=>({name,mimeType:'image/png',buffer})))
  await first.waitForSelector('#filename:has-text("One.png")')
  assert.equal(await first.inputValue('#cutoutModel'),'precision')
  assert.ok(await first.isChecked('#remove'))
  await first.click('#cancelCutout')
  await first.waitForSelector('#remove:enabled')
  assert.equal(await first.isChecked('#remove'),false)
  await first.selectOption('#cutoutModel','standard')
  await first.check('#repeatStyle')
  await first.click('#confirm')
  await first.waitForSelector('#filename:has-text("Two.png")')
  assert.equal(await first.inputValue('#cutoutModel'),'standard')
  assert.equal(await first.isChecked('#remove'),false)
  await first.uncheck('#repeatStyle')
  await first.click('#confirm')
  await first.waitForSelector('#filename:has-text("Three.png")')
  assert.equal(await first.inputValue('#cutoutModel'),'precision')
  assert.ok(await first.isChecked('#remove'))
  await first.click('#cancelCutout')
  await first.click('#skip')
  await first.locator('.person .edit').nth(1).click()
  assert.equal(await first.inputValue('#cutoutModel'),'standard')
  assert.equal(await first.isChecked('#remove'),false)
  console.log('Automatic Precision, original background, reapplying, and explicit batch and edit choices passed.')
  await sample(first)
  assert.ok(await first.evaluate(()=>crossOriginIsolated),'Isolation should be active after navigation')
  await first.waitForFunction(()=>phases.includes('Opening saved model…'))
  await first.click('#cancelCutout')
  assert.equal(requests,1)
  await context.close()
  await launch()
  url.searchParams.set('reopened','1')
  const reopened=context.pages()[0]
  const again=Date.now()
  await sample(reopened)
  const persisted=await result(reopened,again)
  assert.equal(requests,1)
  assert.ok(persisted.equals(baseline),'Restart should preserve the cutout')
  console.log('One model request across two tabs, a reload and a Chrome restart. Identical PNGs.')
  await reopened.click('#restoreBackground')
  await reopened.click('#confirm')
  await reopened.waitForSelector('#layout')
  await reopened.click('#edit')
  assert.equal(await reopened.isChecked('#remove'),false)
  await assertOriginal(reopened,original)
  await reopened.click('#restoreBackground')
  assert.deepEqual(await corner(reopened),[255,255,255,255])
  assert.ok(await reopened.isEnabled('#confirm'))
  assert.equal(requests,1)
  console.log('Original background survives confirmation and re-editing with the cutout still available.')
}finally{
  await context?.close()
  await server?.close()
  if(dirname(profile)===tmpdir()&&profile.startsWith(join(tmpdir(),'photosheet-precision-'))){
    await rm(profile,{recursive:true,force:true,maxRetries:4})
  }
}
