/* Serve the same calibrated files after lossless decompression. Paths stay relative to this Pages project. */
const base=new URL(self.registration.scope);
let manifest;
async function assets(){
 if(!manifest)manifest=fetch(new URL('asset-map.json',base),{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Missing asset map');return r.json();}).catch(e=>{manifest=null;throw e;});
 return manifest;
}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(!['GET','HEAD'].includes(req.method)||u.origin!==base.origin||!u.pathname.startsWith(base.pathname))return;
 const key=decodeURIComponent(u.pathname.slice(base.pathname.length));
 if(!/\.(?:png|jpe?g|webp|rsb|bin|gsb|faces|cert|gz|glb|wasm|ply|svg|ico|ktx2)$/i.test(key))return;
 event.respondWith((async()=>{
  const rec=(await assets())[key];if(!rec)return fetch(req);
  const [file,codec,type,num]=rec;
  const headers=new Headers({'Content-Type':type,'Content-Length':String(num),'Accept-Ranges':'bytes'});
  if(req.method==='HEAD')return new Response(null,{headers});
  const rsp=await fetch(new URL(file,base));if(!rsp.ok)return new Response(null,{status:rsp.status});
  let stream=codec==='identity'?rsp.body:rsp.body.pipeThrough(new DecompressionStream('gzip'));
  if(codec==='gsb-delta'){
   const src=new Uint8Array(await new Response(stream).arrayBuffer()),dst=new Uint8Array(src.length),n=src.length/22;
   if(!Number.isInteger(n))throw Error('Invalid Gaussian stream');
   for(let group=0;group<3;group++)for(let field=0;field<3;field++){
    const base=group*6*n,lo=base+field*2*n,hi=lo+n;let previous=0;
    for(let i=0;i<n;i++){previous=(previous+src[lo+i]+(src[hi+i]<<8))&65535;const pos=base+6*i+2*field;dst[pos]=previous&255;dst[pos+1]=previous>>8;}
   }
   for(let field=0;field<4;field++)for(let i=0;i<n;i++)dst[18*n+4*i+field]=src[(18+field)*n+i];
   stream=new Response(dst).body;
  }
  const range=req.headers.get('Range');if(!range)return new Response(stream,{headers});
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  const start=m?(m[1]?Number(m[1]):Math.max(0,num-Number(m[2]))):-1;
  const end=m&&m[1]&&m[2]?Math.min(num-1,Number(m[2])):num-1;
  if(!m||(!m[1]&&!m[2])||start<0||start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+num}});
  const bytes=await new Response(stream).arrayBuffer();headers.set('Content-Range','bytes '+start+'-'+end+'/'+num);headers.set('Content-Length',String(end-start+1));
  return new Response(bytes.slice(start,end+1),{status:206,headers});
 })());
});
