import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {preview} from 'vite'

// Synthetic test photos only. Keep personal photos out of source and dist.
const method=process.argv[2]||'portrait'
assert.ok(['portrait','precision','standard'].includes(method))
const small=process.argv.includes('--small')
const port=method==='precision'?4188:4189
const url='http://127.0.0.1:'+port+'/'
const server=await preview({preview:{host:'127.0.0.1',port,strictPort:true}})
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(150000)
  const failures=[]
  page.on('pageerror',error=>failures.push(error.message))
  page.on('request',r=>{
    if(/^https?:/.test(r.url())&&(!r.url().startsWith(url)||r.method()!=='GET'))failures.push(r.url())
  })
  await page.goto(url)
  await page.evaluate(async({encoded,small})=>{
    const grid=new Image()
    grid.src='data:image/png;base64,'+encoded
    await grid.decode()
    const w=Math.floor(grid.width/3),h=Math.floor(grid.height/2)
    const items=new DataTransfer()
    window.sources=[]
    window.sheet=document.createElement('canvas')
    window.sheet.width=3*320
    window.sheet.height=2*400
    for(let i=0;i<6;i++){
      const tile=document.createElement('canvas')
      tile.width=small?160:w-4
      tile.height=small?200:h-4
      const ctx=tile.getContext('2d')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(grid,(i%3)*w+2,Math.floor(i/3)*h+2,w-4,h-4,0,0,tile.width,tile.height)
      const blob=await new Promise(resolve=>tile.toBlob(resolve,small?'image/jpeg':'image/png',.78))
      items.items.add(new File([blob],i+(small?'.jpg':'.png'),{type:blob.type}))
      const source=new Image()
      source.src=URL.createObjectURL(blob)
      await source.decode()
      sources.push(source)
    }
    const input=document.querySelector('#file')
    input.files=items.files
    input.dispatchEvent(new Event('change'))
  },{encoded:readFileSync(new URL('portraits.png',import.meta.url)).toString('base64'),small})
  for(let i=0;i<6;i++){
    await page.waitForSelector('#filename:has-text("Photo '+(i+1)+' of 6")')
    if(!i){
      assert.equal(await page.inputValue('#cutoutModel'),'precision')
      assert.ok(await page.isChecked('#remove'))
      if(method!=='precision'){
        await page.click('#cancelCutout')
        await page.selectOption('#cutoutModel',method)
        await page.check('#remove')
        await page.check('#repeatStyle')
      }
    }
    await page.waitForSelector('#remove:enabled')
    assert.equal(await page.inputValue('#cutoutModel'),method)
    assert.ok(await page.isChecked('#remove'))
    const blue=[2,4,5].includes(i)
    await page.click(blue?'#blue':'#white')
    const waiting=page.waitForEvent('download')
    await page.click('#saveOriginalPng')
    const file=await waiting
    const encoded=readFileSync(await file.path()).toString('base64')
    const stats=await page.evaluate(async({encoded,i,blue})=>{
      const img=new Image()
      img.src='data:image/png;base64,'+encoded
      await img.decode()
      const src=sources[i],w=img.width,h=img.height
      if(w!==src.width||h!==src.height)throw Error('Dimensions changed')
      window.sheet.getContext('2d').drawImage(img,i%3*320,Math.floor(i/3)*400,320,400)
      const c=document.createElement('canvas')
      c.width=w;c.height=h
      const ctx=c.getContext('2d',{willReadFrequently:true})
      const pixels=photo=>{
        ctx.drawImage(photo,0,0)
        return ctx.getImageData(0,0,w,h).data
      }
      const before=pixels(src),after=pixels(img)
      const match=(l,t,r,b,color)=>{
        let good=0,total=0
        for(let y=Math.round(t*h);y<b*h;y++)for(let x=Math.round(l*w);x<r*w;x++){
          const j=4*(y*w+x)
          if([0,1,2].every(k=>after[j+k]===(color?color[k]:before[j+k])))good++
          total++
        }
        return good/total
      }
      const background=blue?[67,138,217]:[255,255,255]
      // Interior hair or head covering. The first case includes the curls
      // at the temple, where over-enlarging a small JPEG can cause holes.
      const crown=[
        [.21,.31,.28,.48],[.39,.215,.52,.25],[.43,.205,.53,.235],
        [.46,.23,.55,.26],[.36,.19,.47,.24],[.42,.18,.54,.23]
      ][i]
      return {
        crown:match(...crown),
        ...(i===1?{carvedDoor:match(.38,.09,.58,.145,background)}:{}),
        face:match(.42,.39,.58,.55),clothing:match(.32,.83,.68,.96),
        top:match(0,0,1,.04,background),
        sides:(match(.01,.12,.06,.28,background)+match(.94,.12,.99,.28,background))/2
      }
    },{encoded,i,blue})
    console.log(i+1,stats)
    for(const [region,score] of Object.entries(stats)){
      if(score<(region==='sides' ? .96 : .995))failures.push({i,region,score})
    }
    await page.click('#confirm')
  }
  await page.waitForSelector('#layout')
  assert.equal(await page.locator('.person').count(),6)
  const bytes=await page.evaluate(()=>window.sheet.toDataURL().split(',')[1])
  writeFileSync('test-portraits-'+method+(small?'-small':'')+'.png',Buffer.from(bytes,'base64'))
  assert.deepEqual(failures,[])
}finally{await browser.close();await server.close()}
