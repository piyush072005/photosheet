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


