const unit=x=>Math.max(0,Math.min(1,x))

// Move a soft outline in small steps. Read neighbours from an immutable
// alpha plane so one click cannot cascade through a whole row or column.
export function shiftEdge(canvas,grow){
  const {width:w,height:h}=canvas
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const pixels=ctx.getImageData(0,0,w,h),data=pixels.data
  const alpha=new Uint8Array(w*h)
  for(let i=0;i<alpha.length;i++)alpha[i]=data[i*4+3]
  const passes=Math.max(1,Math.round(Math.max(w,h)/850))
  for(let p=0;p<passes;p++){
    if(p)for(let i=0;i<alpha.length;i++)alpha[i]=data[i*4+3]
    for(let i=0;i<alpha.length;i++){
      if(alpha[i]===(grow?255:0))continue
      const x=i%w
      const left=x?alpha[i-1]:alpha[i],right=x<w-1?alpha[i+1]:alpha[i]
      const above=i>=w?alpha[i-w]:alpha[i],below=i<alpha.length-w?alpha[i+w]:alpha[i]
      data[i*4+3]=grow?Math.max(alpha[i],left,right,above,below):Math.min(alpha[i],left,right,above,below)
    }
  }
  ctx.putImageData(pixels,0,0)
}

export function protectFace(alpha,w,h,image,face){
  if(!face)return
  const [x,y,bw,bh]=face
  let core=0,covered=0
  for(let i=0;i<alpha.length;i++){
    const dx=((i%w+.5)*image.width/w-x)/bw-.5
    const dy=((Math.floor(i/w)+.5)*image.height/h-y)/bh-.5
    const distance=dx*dx+dy*dy
    if(distance<.09){
      core++
      covered+=alpha[i]
      alpha[i]=Math.max(alpha[i],Math.min(1,(.09-distance)/.03))
    }
  }
  if(covered<core*.88)throw Error('Unreliable portrait mask')
}

// Estimate coverage from nearby foreground and background samples, only in
// the uncertain band. In flat or ambiguous light, trust the neural matte.
export function refineAlpha(alpha,rgb,w,h){
  const offsets=[]
  const radius=Math.max(5,Math.round(Math.max(w,h)/55))
  for(let r=1;r<=radius;r=Math.ceil(r*1.65)){
    const count=r===1?8:16
    for(let j=0;j<count;j++){
      const theta=j*Math.PI*2/count
      const dx=Math.round(r*Math.cos(theta)),dy=Math.round(r*Math.sin(theta))
      offsets.push([dx,dy,dx+dy*w,1/Math.sqrt(r)])
    }
  }
  const out=alpha.slice()
  for(let i=0;i<alpha.length;i++){
    const a=alpha[i]
    if(a<=.01||a>=.99)continue
    const x=i%w,y=(i-x)/w
    const r=rgb[4*i],g=rgb[4*i+1],b=rgb[4*i+2]
    let fr=0,fg=0,fb=0,fw=0,br=0,bg=0,bb=0,bw=0
    for(const [dx,dy,offset,weight] of offsets){
      if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue
      const j=i+offset,t=alpha[j]
      if(t>.06&&t<.94)continue
      const cr=rgb[4*j],cg=rgb[4*j+1],cb=rgb[4*j+2]
      // Weight nearby, similar colours more heavily on textured backgrounds.
      const k=weight/(1+((r-cr)**2+(g-cg)**2+(b-cb)**2)/2400)
      if(t>=.94){fr+=k*cr;fg+=k*cg;fb+=k*cb;fw+=k}
      else{br+=k*cr;bg+=k*cg;bb+=k*cb;bw+=k}
    }
    if(!fw||!bw)continue
    br/=bw;bg/=bw;bb/=bw
    const dr=fr/fw-br,dg=fg/fw-bg,db=fb/fw-bb
    const contrast=dr*dr+dg*dg+db*db
    if(contrast<900)continue
    const mix=unit(((r-br)*dr+(g-bg)*dg+(b-bb)*db)/contrast)
    const error=(r-br-mix*dr)**2+(g-bg-mix*dg)**2+(b-bb-mix*db)**2
    const confidence=unit((contrast-900)/5400)/(1+error/1500)
    out[i]=a+confidence*(mix-a)*unit(5*Math.min(a,1-a))
  }
  return out
}

// Work on a higher resolution mask when the original has more edge detail
// than the model input. The source image never passes through the model output.
export function finishMask(image,alpha,w,h){
  const longest=Math.max(image.width,image.height)
  const scale=Math.max(Math.max(w,h),Math.min(longest,1600))/longest
  const canvas=document.createElement('canvas')
  const width=canvas.width=Math.max(1,Math.round(image.width*scale))
  const height=canvas.height=Math.max(1,Math.round(image.height*scale))
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,width,height)
  const pixels=ctx.getImageData(0,0,width,height)
  if(width!==w||height!==h){
    const model=document.createElement('canvas')
    model.width=w;model.height=h
    const source=model.getContext('2d'),data=source.createImageData(w,h)
    for(let i=0;i<alpha.length;i++)data.data[i*4+3]=255*alpha[i]
    source.putImageData(data,0,0)
    ctx.globalCompositeOperation='copy'
    ctx.drawImage(model,0,0,width,height)
    ctx.globalCompositeOperation='source-over'
    const resized=ctx.getImageData(0,0,width,height).data
    alpha=new Float32Array(width*height)
    for(let i=0;i<alpha.length;i++)alpha[i]=resized[4*i+3]/255
  }
  const refined=refineAlpha(alpha,pixels.data,width,height)
  for(let i=0;i<refined.length;i++){
    // Remove residual haze and pin opaque areas without binarising flyaways.
    const a=refined[i]
    pixels.data[4*i+3]=a>=.9?255:a<=.04?0:255*unit((a-.05)/.85)
  }
  ctx.putImageData(pixels,0,0)
  return canvas
}

export function clearSpecks(alpha,w,h,limit=.002){
  const visited=new Uint8Array(alpha.length),queue=new Int32Array(alpha.length)
  function visit(i){
    if(!visited[i]&&alpha[i]>.04){visited[i]=1;queue[end++]=i}
  }
  let end
  for(let start=0;start<alpha.length;start++){
    if(visited[start]||alpha[start]<=.04)continue
    end=0
    visit(start)
    for(let j=0;j<end;j++){
      const i=queue[j]
      if(i%w)visit(i-1)
      if(i%w<w-1)visit(i+1)
      if(i>=w)visit(i-w)
      if(i<w*(h-1))visit(i+w)
    }
    if(end<alpha.length*limit)for(let j=0;j<end;j++)alpha[queue[j]]=0
  }
}


