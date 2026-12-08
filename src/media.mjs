// Local CLI adapter; native n8n uses credentialless HTTP Request download nodes.
export function mediaAdapter(fetcher=fetch) {
  return {async prepare(command){
    try {
      const {media,limits}=command;
      if(!Array.isArray(media)||!media.length||media.length>Math.min(limits?.maxImages??0,4))throw new Error('invalid-media-count');
      let bytes=0;const images=[];
      for(const item of media){
        const url=new URL(item.url);
        if(url.protocol!=='https:'||url.hostname!=='pbs.twimg.com'||url.port||url.username||url.password||!/^\/media\/[A-Za-z0-9_-]+(?:\.(?:jpg|jpeg|png|webp))?$/.test(url.pathname))throw new Error('untrusted-media-url');
        const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(60000)});
        if(!response.ok)throw new Error('media-http:'+response.status);
        const mimeType=(response.headers.get('content-type')??'').split(';')[0];
        if(!['image/jpeg','image/png','image/webp'].includes(mimeType))throw new Error('unsupported-media-type');
        const reader=response.body.getReader(),chunks=[];
        try {for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>Math.min(limits.maxBytes,8388608))throw new Error('media-capacity-exceeded');chunks.push(value);}}finally{await reader.cancel();}
        images.push({url:item.url,base64:Buffer.concat(chunks).toString('base64'),mimeType});
      }
      return {images};
    }catch(error){return {error:error.message};}
  }};
}
