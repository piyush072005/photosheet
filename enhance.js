// Bounded luminance sharpening. Preserve colour, ignore weak compression
// noise and limit halos on high-contrast edges.
export function enhanceDetail(ctx,scale,strength){
  if(!strength)return
  const {width:w,height:h}=ctx.canvas
  const pixels=ctx.getImageData(0,0,w,h),data=pixels.data
  const light=new Float32Array(w*h),blur=new Float32Array(w*h)
  const radius=Math.min(10,Math.max(1,Math.round(scale*1.4)))
  const span=radius*2+1
  for(let i=0,j=0;i<light.length;i++,j+=4)light[i]=.299*data[j]+.587*data[j+1]+.114*data[j+2]
  for(let offset=0;offset<light.length;offset+=w){
    let sum=light[offset]*(radius+1)
    for(let x=1;x<=radius;x++)sum+=light[offset+x]
    for(let x=0;x<w;x++){
      blur[offset+x]=sum/span
      sum+=light[offset+Math.min(w-1,x+radius+1)]-light[offset+Math.max(0,x-radius)]
    }
  }
  const gain=strength*.022
  for(let x=0;x<w;x++){
    let sum=blur[x]*(radius+1)
    for(let y=1;y<=radius;y++)sum+=blur[x+y*w]
    for(let y=0;y<h;y++){
      const i=y*w+x,diff=light[i]-sum/span
      const delta=gain*Math.sign(diff)*Math.min(16,Math.max(0,Math.abs(diff)-1.25))
      const j=i*4
      data[j]+=delta;data[j+1]+=delta;data[j+2]+=delta
      sum+=blur[x+Math.min(h-1,y+radius+1)*w]-blur[x+Math.max(0,y-radius)*w]
    }
  }
  ctx.putImageData(pixels,0,0)
}
