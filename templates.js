import {capacity,paperSize} from './packing.js'
const key='photosheet.printTemplates.v1'
const $=id=>document.getElementById(id)
const normalize=name=>name.trim().toLowerCase()
const fields=['paper','orientation','width','height','units','split','autoMargin','lines','print','pdf','word']
const measurements=['left','right','top','bottom','horizontal','vertical']
const format='photosheet.templates'
function valid(t){
  const measure=n=>Number.isFinite(n)&&n>=0&&n<=558.8
  return t&&typeof t.name==='string'&&t.name.trim()&&t.name.length<=60&&
    ['a4','4x6','5x7','custom'].includes(t.paper)&&['portrait','landscape'].includes(t.orientation)&&
    ['mm','in'].includes(t.units)&&[t.width,t.height].every(n=>measure(n)&&n>0)&&
    measurements.every(k=>measure(t.settings?.[k]))&&
    [t.split,t.autoMargin,t.lines,t.print,t.pdf,t.word].every(v=>typeof v==='boolean')
}
// Whitelist settings on both sides of the file boundary.
function portable(t){
  return {name:t.name.trim(),preferred:t.preferred===true,
    ...Object.fromEntries(fields.map(k=>[k,t[k]])),
    settings:Object.fromEntries(measurements.map(k=>[k,t.settings[k]]))}
}
function checkBackup(data){
  if(data?.format!==format||data.version!==1||!Array.isArray(data.templates)||!data.templates.length)return false
  const names=new Set()
  for(const t of data.templates){
    if(!valid(t)||typeof t.preferred!=='boolean'||names.has(normalize(t.name)))return false
    names.add(normalize(t.name))
    const {left,right,top,bottom,horizontal,vertical}=t.settings
    if(measurements.some(k=>!Number.isInteger(t.settings[k]*10)))return false
    if(!t.split&&(left!==right||left!==top||left!==bottom||horizontal!==vertical))return false
    if(left+right>=t.width||top+bottom>=t.height)return false
    if(t.autoMargin&&[left,right,top,bottom].some(v=>v!==(Math.min(t.width,t.height)<=150?4:8)))return false
    const [short,long]=[Math.min(t.width,t.height),Math.max(t.width,t.height)]
    const preset={a4:[210,297],'4x6':[101.6,152.4],'5x7':[127,177.8]}[t.paper]
    if(preset&&(short!==preset[0]||long!==preset[1]))return false
    if(short!==long&&(t.orientation==='landscape')!==(t.width>t.height))return false
  }
  return data.templates.filter(t=>t.preferred).length<=1
}
function merge(current,backup,choices){
  const byName=new Map(current.map(t=>[normalize(t.name),t]))
  // Reserve incoming names as well, so a copy can't displace a later import.
  const reserved=new Set([...byName.keys(),...backup.map(t=>normalize(t.name))])
  const outcomes=new Map()
  const hasDefault=current.some(t=>t.preferred)
  let added=0,renamed=0,replaced=0,skipped=0
  for(const source of backup){
    const item=portable(source)
    const match=byName.get(normalize(item.name))
    const choice=choices.get(source)
    if(match&&choice!=='replace'&&choice!=='both'){
      skipped++
      outcomes.set(source,'Will keep the saved template unchanged.')
      continue
    }
    if(hasDefault)item.preferred=false
    if(match&&choice==='replace'){
      item.name=match.name
      if(match.preferred)item.preferred=true
      byName.set(normalize(item.name),item)
      outcomes.set(source,'Will replace the saved settings.'+(item.preferred?' This will be the default.':''))
      replaced++
      continue
    }
    if(match){
      let n=1
      do{
        const suffix=' ('+(++n)+')'
        item.name=source.name.trim().slice(0,60-suffix.length).trimEnd()+suffix
      }while(reserved.has(normalize(item.name)))
      reserved.add(normalize(item.name))
      renamed++
    }
    outcomes.set(source,(match?'Will save as “'+item.name+'”':'New template')+
      (item.preferred?' · Will become default':source.preferred?' · Keeping current default':''))
    byName.set(normalize(item.name),item)
    added++
  }
  return {next:[...byName.values()],added,renamed,replaced,skipped,outcomes}
}
function miniature(t){
  const paper=paperSize(t.width,t.height,t.settings)
  const count=capacity({w:35,h:45},paper)
  const columns=Math.floor(paper.usableWidth/(350+paper.gapX))
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('viewBox',[-2,-2,t.width+4,t.height+4].join(' '))
  function rect(x,y,width,height,fill,stroke){
    const box=document.createElementNS(svg.namespaceURI,'rect')
    for(const [key,value] of Object.entries({x,y,width,height,fill,stroke}))box.setAttribute(key,value)
    svg.append(box)
  }
  rect(0,0,t.width,t.height,'white','#a0aec2')
  for(let i=0;i<count;i++){
    rect(paper.left+i%columns*(35+paper.horizontal),paper.top+Math.floor(i/columns)*(45+paper.vertical),
      35,45,'#c3d9fc',t.lines?'#56667e':'white')
  }
  return {svg,count}
}
function read(){
  const raw=localStorage.getItem(key)
  if(raw===null)return []
  const items=JSON.parse(raw)
  if(!Array.isArray(items)||!items.every(valid))throw Error('Invalid template data')
  return items
}
function description(t){
  const {left,right,top,bottom,horizontal,vertical}=t.settings
  const dimensions=t.units==='in'?[t.width,t.height].map(n=>Number((n/25.4).toFixed(3))).join(' × ')+' in':t.width+' × '+t.height+' mm'
  const formats=[t.print&&'print',t.pdf&&'PDF',t.word&&'Word'].filter(Boolean)
  const lines=t.lines?(formats.join(', ')||'preview only'):'off'
  const margins=t.split?'Left '+left+', right '+right+', top '+top+', bottom '+bottom:'Margins '+left
  const gaps=t.split?'Column gap '+horizontal+' mm, row gap '+vertical:'Spacing '+horizontal
  return dimensions+' · '+t.orientation+' · '+margins+' mm · '+gaps+' mm · Cutting lines '+lines
}
export function setupTemplates(capture,apply){
  const dialog=$('templateDialog'),form=$('templateForm'),name=$('templateName'),error=$('templateError')
  const preferred=$('templateDefault'),notice=$('replaceNotice')
  let draft,items=[]
  const file=$('backupFile'),feedback=$('transferStatus')
  const review=$('transferReview'),all=$('selectTemplates'),confirm=$('confirmTransfer')
  function clearReview(){
    review.hidden=true
    all.indeterminate=all.checked=false
    confirm.disabled=true
    all.onchange=confirm.onclick=$('reviewList').onchange=null
    $('reviewList').replaceChildren()
  }
  dialog.addEventListener('close',clearReview)
  function showLibrary(){
    clearReview()
    $('templateIntro').hidden=$('templateLibrary').hidden=false
    $('templateTitle').textContent='Print templates'
    error.textContent=''
    list()
  }
  $('cancelTransfer').onclick=showLibrary
  function preview(templates,importing){
    const container=$('reviewList')
    const saved=new Map(items.map(t=>[normalize(t.name),t]))
    const choices=new Map()
    const action=importing?'Import':'Export'
    $('templateTitle').textContent=action+' templates'
    $('templateIntro').hidden=$('templateLibrary').hidden=true
    review.hidden=false
    confirm.textContent=action+' selected'
    container.replaceChildren()
    const rows=templates.map(t=>{
      const row=document.createElement('label'),check=document.createElement('input')
      const details=document.createElement('span'),title=document.createElement('b')
      const info=document.createElement('small'),outcome=document.createElement('small')
      const {svg,count}=miniature(t)
      row.className='reviewItem'
      check.type='checkbox'
      check.setAttribute('aria-label',t.name)
      title.textContent=t.name+(t.preferred?' · Default':'')
      info.textContent=description(t)+' · '+(count?count+' per example page':'Example photo too large')
      outcome.className='outcome'
      details.append(title,info,outcome)
      row.append(check,svg,details)
      const match=importing&&saved.get(normalize(t.name))
      if(match){
        const card=document.createElement('div'),controls=document.createElement('div')
        const select=document.createElement('select'),label=document.createElement('label')
        const comparison=document.createElement('details'),summary=document.createElement('summary')
        const existing=document.createElement('small')
        card.className='conflictCard'
        controls.className='conflictControls'
        label.textContent='Name already saved'
        select.setAttribute('aria-label','Duplicate action for '+t.name)
        select.add(new Option('Skip','skip'))
        select.add(new Option('Replace','replace'))
        select.add(new Option('Keep both','both'))
        select.onchange=()=>{
          check.checked=true
          choices.set(t,select.value)
        }
        label.append(select)
        summary.textContent='Compare saved settings'+(match.preferred?' (default)':'')
        existing.textContent=description(match)
        comparison.append(summary,existing)
        controls.append(label,comparison)
        card.append(row,controls)
        container.append(card)
      }else container.append(row)
      return {check,t,outcome}
    })
    const selected=()=>rows.filter(row=>row.check.checked).map(row=>row.t)
    function update(){
      const chosen=selected()
      all.checked=chosen.length===rows.length
      all.indeterminate=chosen.length>0&&!all.checked
      confirm.disabled=!chosen.length
      $('selectionCount').textContent=chosen.length+' of '+rows.length+' selected'
      if(importing){
        const {outcomes}=merge(items,chosen,choices)
        for(const row of rows){
          row.outcome.textContent=outcomes.get(row.t)||''
          row.outcome.classList.toggle('overwrite',choices.get(row.t)==='replace')
        }
      }
    }
    all.onchange=()=>{
      for(const row of rows)row.check.checked=all.checked
      update()
    }
    container.onchange=update
    confirm.onclick=()=>{
      const chosen=selected()
      if(!chosen.length)return
      if(importing)importSelected(chosen,choices,templates)
      else exportSelected(chosen)
    }
    update()
    container.scrollTop=dialog.scrollTop=0
    all.focus()
  }
  $('exportTemplates').onclick=()=>{
    error.textContent=feedback.textContent=''
    try{
      items=read()
      if(!items.length)return list()
      preview(items,false)
    }catch{error.textContent='Could not read saved templates. Check browser storage settings.'}
  }
  function exportSelected(chosen){
    try{
      const backup={format,version:1,templates:chosen.map(portable)}
      const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}))
      const link=document.createElement('a')
      link.href=url
      link.download='photosheet-templates-'+new Date().toISOString().slice(0,10)+'.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(url),60000)
      showLibrary()
      feedback.textContent='Exported '+chosen.length+' template'+(chosen.length===1?'':'s')+'. Choose Import JSON on another device to restore the file.'
    }catch{error.textContent='Could not export the templates. Check browser storage and download permissions.'}
  }
  $('importTemplates').onclick=()=>file.click()
  file.onchange=async()=>{
    const selected=file.files[0]
    file.value=''
    if(!selected)return
    feedback.textContent=error.textContent=''
    if(selected.size>16*1024*1024){
      error.textContent='This file exceeds the 16 MB backup limit.'
      return
    }
    let data
    try{
      data=JSON.parse(await selected.text())
      if(!checkBackup(data))throw Error('Invalid backup')
    }catch{
      error.textContent='Choose a valid PhotoSheet JSON backup. No templates were changed.'
      return
    }
    try{
      if(!dialog.open||$('templateLibrary').hidden)return
      items=read()
      preview(data.templates.map(portable),true)
    }catch{error.textContent='Could not read saved templates. Check browser storage settings.'}
  }
  function importSelected(chosen,choices,templates){
    try{
      const latest=read()
      if(JSON.stringify(latest)!==JSON.stringify(items)){
        items=latest
        preview(templates,true)
        error.textContent='Saved templates changed during preview. Review your choices again.'
        return
      }
      const {next,added,renamed,replaced,skipped}=merge(items,chosen,choices)
      if((added||replaced)&&!write(next))return
      showLibrary()
      const imported=added+replaced
      feedback.textContent='Imported '+imported+' template'+(imported===1?'':'s')+'.'+
        (replaced?' Replaced '+replaced+'.':'')+
        (renamed?' Renamed '+renamed+' to keep existing settings.':'')+
        (skipped?' Skipped '+skipped+' already saved.':'')
    }catch{error.textContent='Could not read saved templates. Check browser storage settings.'}
  }
  function message(text){
    $('templateMessage').hidden=false
    $('templateMessage').textContent=text
  }
  function open(saving){
    review.hidden=true
    $('templateIntro').hidden=false
    form.hidden=!saving
    $('templateLibrary').hidden=saving
    $('templateTitle').textContent=saving?'Save template':'Print templates'
    error.textContent=feedback.textContent=''
    $('transfer').hidden=false
    dialog.showModal()
    try{items=read()}catch{
      form.hidden=$('templateLibrary').hidden=true
      error.textContent='Cannot read templates. Check browser storage settings.'
      $('templateLibrary').hidden=false
      $('transfer').hidden=true
      $('templateList').replaceChildren()
      return
    }
    if(!saving)return list()
    draft=capture()
    form.reset()
    $('templateSummary').textContent=description(draft)
    name.oninput()
    name.focus()
  }
  function write(next){
    try{
      localStorage.setItem(key,JSON.stringify(next))
      items=next
      return true
    }catch{
      error.textContent='Could not save changes. Check browser storage space and permissions.'
      return false
    }
  }
  function list(){
    $('exportTemplates').disabled=!items.length
    const container=$('templateList')
    container.replaceChildren()
    if(!items.length)container.textContent='No templates yet. Choose Save template on the print screen to create one.'
    for(const t of items){
      const row=document.createElement('div'),title=document.createElement('b')
      const info=document.createElement('small'),actions=document.createElement('div')
      row.className='savedTemplate'
      title.textContent=t.name+(t.preferred?' · Default':'')
      info.textContent=description(t)
      actions.className='templateActions'
      function action(label,style,handler){
        const button=document.createElement('button')
        button.textContent=label
        button.className=style
        button.onclick=handler
        actions.append(button)
      }
      if(!$('layout').hidden)action('Apply','primary',()=>{
        apply(t)
        dialog.close()
        message('Applied “'+t.name+'”.')
      })
      action(t.preferred?'Clear default':'Set default','back',()=>{
        if(write(items.map(entry=>({...entry,preferred:t===entry&&!entry.preferred}))))list()
      })
      action('Delete','back delete',()=>{
        actions.replaceChildren()
        action('Cancel','back',list)
        action('Confirm delete','warning',()=>{
          if(write(items.filter(entry=>entry!==t))){
            message('Deleted “'+t.name+'”.')
            list()
          }
        })
      })
      row.append(title,info,actions)
      container.append(row)
    }
  }
  const matching=()=>items.find(t=>normalize(t.name)===normalize(name.value))
  name.oninput=()=>{
    const existing=matching()
    $('storeTemplate').disabled=!name.value.trim()
    $('storeTemplate').textContent=existing?'Replace template':'Save template'
    notice.hidden=!existing
    notice.textContent=existing?'This will replace “'+existing.name+'”.':''
    if(existing)preferred.checked=!!existing.preferred
  }
  form.onsubmit=e=>{
    e.preventDefault()
    if(!name.value.trim())return
    const t={...draft,name:name.value.trim(),preferred:preferred.checked}
    const previous=matching()
    const remaining=items.filter(item=>item!==previous)
    if(write([t,...remaining.map(item=>t.preferred?{...item,preferred:false}:item)])){
      dialog.close()
      message('Saved “'+t.name+'” in this browser.')
    }
  }
  $('saveTemplate').onclick=()=>open(true)
  $('homeTemplates').onclick=$('templates').onclick=()=>open(false)
  for(const close of dialog.querySelectorAll('.dismiss'))close.onclick=()=>dialog.close()
  return ()=>{
    let preferred
    try{preferred=read().find(t=>t.preferred)}catch{return}
    if(preferred){
      apply(preferred)
      message('Applied default template “'+preferred.name+'”.')
    }
  }
}
