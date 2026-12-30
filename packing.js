// Pack in tenths of a millimetre. Only charge spacing between neighbours.
export function paperSize(width,height,settings={}){
  const margin=Math.min(width,height)<=150?4:8
  const {left=margin,right=margin,top=margin,bottom=margin,horizontal=2,vertical=2}=settings
  const gapX=Math.round(horizontal*10),gapY=Math.round(vertical*10)
  return {width,height,left,right,top,bottom,horizontal,vertical,gapX,gapY,
    usableWidth:Math.max(0,Math.round(10*(width-left-right)))+gapX,
    usableHeight:Math.max(0,Math.round(10*(height-top-bottom)))+gapY}
}
export const capacity=({w,h},paper)=>Math.floor(paper.usableWidth/(10*w+paper.gapX))*Math.floor(paper.usableHeight/(10*h+paper.gapY))

function place(page,person,id,{usableWidth:width,usableHeight:height,gapX,gapY}){
  const dx=person.w*10+gapX,dy=person.h*10+gapY
  let best
  for(const y of page.ys){
    if(y+dy>height||y>best?.y)continue
    for(const x of page.xs){
      if(x+dx>width||(y===best?.y&&x>=best.x))continue
      if(page.cells.some(p=>x<p.right&&x+dx>p.x&&y<p.bottom&&y+dy>p.y))continue
      best={person,id,x,y,right:x+dx,bottom:y+dy}
    }
  }
  if(!best)return false
  page.cells.push(best)
  page.xs.add(best.right)
  page.ys.add(best.bottom)
  page.bottom=Math.max(page.bottom,best.bottom)
  return true
}

function arrange(entries,paper){
  const pages=[]
  // A page that has run out of space for one size may still fit another.
  const firstCandidate=new Map()
  for(const {person,id} of entries){
    const key=person.w+'x'+person.h
    let index=firstCandidate.get(key)??0
    for(let n=0;n<person.copies;n++){
      while(true){
        if(!pages[index])pages.push({cells:[],xs:new Set([0]),ys:new Set([0]),bottom:0})
        if(place(pages[index],person,id,paper))break
        if(!pages[index].cells.length)throw Error('Photo exceeds printable area')
        index++
      }
    }
    firstCandidate.set(key,index)
  }
  return pages
}
export function pack(people,paper){
  const entries=people.map((person,id)=>({person,id})).filter(e=>e.person.copies)
  const orders=[entries]
  if(entries.length>1){
    orders.push(entries.slice().sort(({person:a},{person:b})=>b.h-a.h||b.w-a.w),
      entries.slice().sort(({person:a},{person:b})=>b.w-a.w||b.h-a.h))
  }
  const best=orders.map(order=>arrange(order,paper)).sort((a,b)=>a.length-b.length||
    (a.at(-1)?.bottom??0)-(b.at(-1)?.bottom??0))[0]
  return best.map(page=>page.cells.map(({person,id,x,y})=>({
    x:paper.left+x/10,y:paper.top+y/10,w:person.w,h:person.h,photo:person.photo,filename:person.filename,id
  })))
}
