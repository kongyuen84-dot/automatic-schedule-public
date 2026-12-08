// Local HTTP adapter only; native n8n uses its HTTP Request nodes instead.
export function ollamaAdapter(fetcher = fetch) {
  const request = async r => {
    const response = await fetcher(r.url,{method:r.method,headers:r.body?{'content-type':'application/json'}:undefined,body:r.body?JSON.stringify(r.body):undefined,signal:AbortSignal.timeout(240000)});
    return {statusCode:response.status,body:await response.json()};
  };
  return {ps:request,extract:request,unload:request,show:request,tags:request,version:request};
}
