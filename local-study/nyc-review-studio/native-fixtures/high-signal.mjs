import * as THREE from 'three';

export async function installOpeningFixtures(adapter){
  const base=new URL('./assets/',import.meta.url);
  const registered=new URLSearchParams(location.search).has('survey');
  const street=registered?await (await import('./registered-street.mjs')).measuredStreet(adapter):null;
  if(street){
    const layered=new URLSearchParams(location.search).has('layers');
    adapter.surveyParts={head:true,surfaces:true,roadside:true,stores:true,replace:true,occlusion:layered,backdrops:layered,curbs:layered,sequence:new URLSearchParams(location.search).has('sequence')};
    adapter.surveyParts.lips=adapter.surveyParts.sequence;
    adapter.surveyParts.block=adapter.surveyParts.brackets=new URLSearchParams(location.search).has('passage');
    adapter.surveyParts.ornaments=adapter.surveyParts.block;
    adapter.surveyParts.surround=new URLSearchParams(location.search).has('surround');
    adapter.surveyParts.footway=new URLSearchParams(location.search).has('footway');
    adapter.surveyParts.frontsignal=new URLSearchParams(location.search).has('frontsignal');
    adapter.surveyParts.mastassembly=new URLSearchParams(location.search).has('mastgs');
    adapter.surveyParts.corner=new URLSearchParams(location.search).has('cornergs');
    adapter.surveyParts.shopSigns=new URLSearchParams(location.search).has('signfaces');
  }
  const retiredHead={value:new THREE.Vector3(1,0,0)};
  if(street)retiredHead.value.set(Math.min(...street.oldHeadRows)-1e-6,Math.max(...street.oldHeadRows)+1e-6,0);
  const request=async file=>{
    const response=await fetch(new URL(file,base));
    if(!response.ok)throw Error('Opening fixture '+file+' '+response.status);
    return response;
  };
  const info=await (await request('opening.json')).json();
  const win=adapter.app.renderer.domElement.ownerDocument.defaultView;
  const sites=await Promise.all(info.anchors.map(async site=>{
    const rotation=new THREE.Matrix3().set(...site.rot),eye=new THREE.Vector3(...site.eye);
    const repairImage=await new THREE.TextureLoader().loadAsync(new URL(site.station+'-repair.png',base).href);
    const repair=adapter.nativeTexture(repairImage);repairImage.dispose();repair.flipY=false;repair.colorSpace=THREE.NoColorSpace;repair.needsUpdate=true;
    const wall=new THREE.Scene(),signal=new THREE.Scene();
    await Promise.all(site.layers.map(async layer=>{
      const depthFile=(street&&layer.layer==='signal'?'../survey/':'')+layer.file+'.bin';
      const [bytes,image]=await Promise.all([(await request(depthFile)).arrayBuffer(),new THREE.TextureLoader().loadAsync(new URL(layer.file+'.png',base).href)]);
      const tex=adapter.nativeTexture(image);image.dispose();tex.flipY=false;tex.colorSpace=THREE.NoColorSpace;tex.needsUpdate=true;
      const depth=new Uint16Array(bytes),[height,width]=layer.grid;
      if(depth.length!==width*height)throw Error('Incomplete opening fixture geometry');
      const pos=new win.Float32Array(width*height*3),uv=new win.Float32Array(width*height*2);
      const idx=new win.Uint32Array((width-1)*(height-1)*6);
      const p=new THREE.Vector3();let n=0;
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const j=y*width+x,px=Math.min(x*layer.step+.5,info.size-.5),py=Math.min(y*layer.step+.5,info.size-.5);
        p.set((px-info.size/2)/info.focal,(py-info.size/2)/info.focal,1).multiplyScalar(depth[j]/200).applyMatrix3(rotation).add(eye);
        p.toArray(pos,j*3);uv[j*2]=px/info.size;uv[j*2+1]=py/info.size;
        if(x+1<width&&y+1<height){idx.set([j,j+width,j+1,j+1,j+width,j+width+1],n);n+=6;}
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(pos,3));
      geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));geometry.setIndex(new THREE.BufferAttribute(idx,1));
      const material=new THREE.ShaderMaterial({side:THREE.DoubleSide,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
        uniforms:{image:{value:tex},repair:{value:repair},joint:{value:new THREE.Vector3(...info.joint)},weight:{value:1},furniture:{value:null},useDepth:{value:false},bufferSize:{value:new THREE.Vector2()}},
        vertexShader:'varying vec2 coord;varying vec3 world;void main(){coord=uv;world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}',
        fragmentShader:`varying vec2 coord;varying vec3 world;uniform sampler2D image,furniture,repair;uniform vec3 joint;uniform float weight;uniform bool useDepth;uniform vec2 bufferSize;
        void main(){vec4 c=texture2D(image,coord);float a=c.a*weight;if(a<.012)discard;
        if(useDepth){vec4 f=texture2D(furniture,gl_FragCoord.xy/bufferSize);float d=exp2(f.r*12.)-1.;
        bool oldHead=texture2D(repair,coord).r>.5 && abs(d-length(joint-cameraPosition))<2.8;
        if(f.a>.5&&!oldHead&&d+1.<length(world-cameraPosition))discard;}
        gl_FragColor=vec4(c.rgb,a);}`});
      const mesh=new THREE.Mesh(geometry,material);
      (layer.layer==='signal'?signal:wall).add(mesh);
    }));
    return {eye,wall,signal,repair};
  }));
  const size=new THREE.Vector2(),localEye=new THREE.Vector3(),joint=new THREE.Vector3(...info.joint);
  return {retiredHead,beforeFrame(cam,enabled){
    if(!street)return;
    street.update(cam.position);localEye.copy(street.referenceEye).applyMatrix4(street.inverseFixtures);
    const distance=Math.min(...sites.map(s=>s.eye.distanceTo(localEye)));
    retiredHead.value.z=enabled&&adapter.surveyParts.head&&adapter.surveyParts.replace?1-THREE.MathUtils.smoothstep(distance,2.1,4.6):0;
  },draw(r,render,cam,type,mask){
    street?.update(cam.position);
    if(type==='sequence'){
      if(street&&adapter.surveyParts.sequence)street.draw(r,render,cam,'sequence',mask);
      if(street&&adapter.surveyParts.surround)street.draw(r,render,cam,'mast-surround',mask);
      if(street&&adapter.surveyParts.frontsignal&&adapter.surveyParts.head)street.draw(r,render,cam,'chase-signal',mask);
      if(street&&adapter.surveyParts.mastassembly)street.draw(r,render,cam,'mast-assembly',mask);
      return;
    }
    if(type==='detail'){
      if(street&&adapter.surveyParts.block)street.draw(r,render,cam,'block-wall',mask);
      if(street&&adapter.surveyParts.backdrops)street.draw(r,render,cam,'backdrop',mask);
      if(street&&adapter.surveyParts.shopSigns)street.draw(r,render,cam,'store-sign-face',mask);
      if(street&&adapter.surveyParts.occlusion&&adapter.surveyParts.roadside)street.draw(r,render,cam,'observed-flag',mask);
      if(street&&adapter.surveyParts.ornaments)street.draw(r,render,cam,'block-fixture',mask);
      return;
    }
    if(street&&(type==='signal'?adapter.surveyParts.roadside:adapter.surveyParts.surfaces))street.draw(r,render,cam,type,mask);
    if(type==='road'){
      if(street&&adapter.surveyParts.surfaces&&adapter.surveyParts.corner)street.draw(r,render,cam,'corner-ground',mask);
      return;
    }
    if(street&&!adapter.surveyParts.head)return;
    localEye.copy(street?street.referenceEye:cam.position);if(street)localEye.applyMatrix4(street.inverseFixtures);
    const ranked=sites.map(s=>({s,d:localEye.distanceTo(s.eye)})).sort((a,b)=>a.d-b.d);
    const first=ranked[0],second=ranked[1],fade=1-THREE.MathUtils.smoothstep(first.d,2.1,4.6);
    if(fade<=0)return;
    const cross=.5*(1-THREE.MathUtils.smoothstep(second.d-first.d,0,.9));
    r.getDrawingBufferSize(size);
    for(const [record,weight] of [[second,(street&&cross>.001?1:cross)*fade],[first,(1-cross)*fade]]){
      if(weight<.001)continue;
      for(const m of record.s[type].children){
        const u=m.material.uniforms;u.weight.value=weight;u.furniture.value=mask;u.useDepth.value=!!mask;u.bufferSize.value.copy(size);
        if(street){m.matrixAutoUpdate=false;m.matrix.copy(street.fixtures);m.matrixWorldNeedsUpdate=true;u.joint.value.copy(joint).applyMatrix4(street.fixtures);}
      }
      render.call(r,record.s[type],cam);
    }
  },dispose(){street?.dispose();delete adapter.surveyParts;for(const s of sites){s.repair.dispose();for(const group of [s.wall,s.signal])for(const m of group.children){
    m.geometry.dispose();m.material.uniforms.image.value.dispose();m.material.dispose();
  }}}};
}
