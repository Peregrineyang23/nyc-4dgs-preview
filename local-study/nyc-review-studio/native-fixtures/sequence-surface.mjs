import * as THREE from 'three';

export async function readSequence(item,base,adapter){
  const [response,photo]=await Promise.all([fetch(new URL(item.file,base)),
    new THREE.TextureLoader().loadAsync(new URL(item.photo,base).href)]);
  try{
    if(!response.ok)throw Error('Stereo depth HTTP '+response.status);
    const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    adapter.check();
    const [h,w]=item.grid,n=h*w;
    if(bytes.byteLength!==n*5)throw Error('Invalid stereo surface size');
    const depth=new Float32Array(bytes,0,n),cells=new Uint8Array(bytes,n*4);
    const {realm}=adapter,pos=new realm.Float32Array(n*3),uv=new realm.Float32Array(n*2);
    const indices=new realm.Uint32Array(item.triangles*3),r=item.rotation,e=item.camera;let cursor=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=y*w+x,z=depth[j],u=(2*x+.5)/item.size,v=(2*y+.5)/item.size;
      const px=(u-.5)*item.size*z/item.focal,py=(v-.5)*item.size*z/item.focal;
      pos[3*j]=e[0]+r[0]*px+r[1]*py+r[2]*z;
      pos[3*j+1]=e[1]+r[3]*px+r[4]*py+r[5]*z;
      pos[3*j+2]=e[2]+r[6]*px+r[7]*py+r[8]*z;
      uv[2*j]=u;uv[2*j+1]=v;
      if(cells[j]&1){indices[cursor++]=j;indices[cursor++]=j+w;indices[cursor++]=j+1}
      if(cells[j]&2){indices[cursor++]=j+1;indices[cursor++]=j+w;indices[cursor++]=j+w+1}
    }
    if(cursor!==indices.length)throw Error('Incomplete calibrated surface');
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setIndex(new THREE.BufferAttribute(indices,1));
    const image=adapter.nativeTexture(photo);image.flipY=false;image.colorSpace=THREE.NoColorSpace;image.needsUpdate=true;
    return {g,image};
  }finally{photo.dispose()}
}
