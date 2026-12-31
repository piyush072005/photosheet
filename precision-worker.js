// GitHub Pages doesn't set isolation headers. Apply them to PhotoSheet on
// subsequent visits so the ONNX runtime can share memory across CPU cores.
// No forced reload, response caching or interception of model requests.
const scope=self.registration.scope
self.addEventListener('fetch',event=>{
  const {request}=event
  if(request.method!=='GET'||!request.url.startsWith(scope))return
  const path=request.url.slice(scope.length).split('?')[0]
  const page=request.mode==='navigate'&&(path===''||path==='index.html')
  const worker=request.destination==='worker'&&path.startsWith('assets/')
  if(!page&&!worker)return
  event.respondWith(fetch(request).then(response=>{
    if(!response.ok||response.redirected)return response
    const headers=new Headers(response.headers)
    if(page)headers.set('Cross-Origin-Opener-Policy','same-origin')
    headers.set('Cross-Origin-Embedder-Policy','require-corp')
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
  }))
})
