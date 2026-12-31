import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const url=process.argv[2]||'https://piyush072005.github.io/photosheet/'
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
  page.on('request',r=>{if(r.method()!=='GET')errors.push(r.method()+' '+r.url())})
  page.setDefaultTimeout(60000)
  await page.goto(url)
  const checkWidth=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await checkWidth()
  await page.click('#trySample')
  await page.waitForSelector('#editor')
  assert.match(await page.innerText('#tip'),/Auto-cropped/)
  await checkWidth()
  await page.check('#guideToggle')
  await page.check('#remove')
  await page.waitForSelector('#remove:enabled')
  assert.ok(await page.isChecked('#remove'))
  assert.equal(await page.inputValue('#cutoutModel'),'portrait')
  assert.equal(await page.locator('#cutoutModel option[value="precision"]').count(),1)
  if(process.argv.includes('--precision')){
    await page.selectOption('#cutoutModel','precision')
    await page.waitForSelector('#remove:enabled',{timeout:240000})
    assert.equal(await page.inputValue('#cutoutModel'),'precision',await page.innerText('#progress'))
    assert.ok(await page.isChecked('#remove'))
    console.log('Precision completed on the sample')
  }
  await page.click('#blue')
  await page.click('#trimEdge')
  await page.click('#undo')
  await page.click('#erase')
  await page.locator('#result').click()
  await page.click('#undo')
  await page.click('#move')
  await page.check('#enhance')
  await page.click('#compare')
  await page.press('#reveal','ArrowRight')
  assert.equal(await page.inputValue('#reveal'),'51')
  await page.press('#reveal','End')
  assert.match(await page.innerText('#resolution'),/1654 × 2126/)
  await checkWidth()
  for(const id of ['saveOriginalPng','saveJpeg','pdf','word']){
    if(id==='pdf'){
      await page.click('#confirm')
      await page.fill('#count','31')
      assert.equal(await page.innerText('#pageNumber'),'Page 1 of 2')
      await checkWidth()
    }
    const downloading=page.waitForEvent('download')
    await page.click('#'+id)
    const file=await downloading
    assert.equal(await file.failure(),null)
    console.log(file.suggestedFilename())
  }
  assert.deepEqual(errors,[])
  console.log('Mobile sample, face detection, background removal and downloads passed on '+url)
}finally{await browser.close()}

