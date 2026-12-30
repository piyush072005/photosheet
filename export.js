import {jsPDF} from 'jspdf'
import {Document,Packer,ImageRun,Paragraph} from 'docx'

const lineWidth=0.15 // millimetres
const lineColor='858585'

export function pdf(pages,includeLines,{width,height}){
  const format=[width,height],orientation=width>height?'landscape':'portrait'
  const file=new jsPDF({unit:'mm',format,orientation})
  pages.forEach((spots,index)=>{
    if(index)file.addPage(format,orientation)
    if(includeLines)file.setDrawColor('#'+lineColor).setLineWidth(lineWidth)
    for(const {x,y,w,h,photo,id} of spots){
      file.addImage(photo,'JPEG',x,y,w,h,'portrait'+id)
      if(includeLines)file.rect(x-lineWidth/2,y-lineWidth/2,w+lineWidth,h+lineWidth)
    }
  })
  file.save('passport-photos.pdf')
}
export async function word(pages,includeLines,{width,height,left,right,top,bottom}){
  const bytes=new Map()
  for(const spots of pages)for(const {id,photo} of spots){
    if(!bytes.has(id))bytes.set(id,Uint8Array.from(atob(photo.split(',')[1]),c=>c.charCodeAt(0)))
  }
  // Anchor each sheet to its own paragraph, with no break after the last one.
  const children=pages.map((spots,index)=>new Paragraph({
    pageBreakBefore:index>0,
    children:spots.map(({x,y,w,h,id})=>new ImageRun({
      type:'jpg',data:bytes.get(id),transformation:{width:w*96/25.4,height:h*96/25.4},
      outline:includeLines?{type:'solidFill',solidFillType:'rgb',value:lineColor,width:lineWidth*36000}:undefined,
      floating:{horizontalPosition:{relative:'page',offset:Math.round(x*36000)},
        verticalPosition:{relative:'page',offset:Math.round(y*36000)},allowOverlap:true}
    }))
  }))
  const twips=mm=>Math.round(mm*1440/25.4)
  // docx swaps the two dimensions when emitting landscape page settings.
  const size={width:twips(Math.min(width,height)),height:twips(Math.max(width,height)),
    orientation:width>height?'landscape':'portrait'}
  const page={size,margin:{left:twips(left),right:twips(right),top:twips(top),bottom:twips(bottom),header:0,footer:0}}
  const doc=new Document({sections:[{properties:{page},children}]})
  const url=URL.createObjectURL(await Packer.toBlob(doc))
  const a=document.createElement('a')
  a.href=url;a.download='passport-photos.docx';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
