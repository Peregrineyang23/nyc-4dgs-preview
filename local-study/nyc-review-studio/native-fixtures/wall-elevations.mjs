import * as THREE from 'three';
import {gaussianSurfaceMesh} from './architectural-surfels.mjs';

const wallFragment=`uniform sampler2D surface,rangeMap,guard0,guard1,guard2,furniture;
uniform vec2 drawing,projection,clipZW;uniform vec3 usable;uniform bool gaussian,overlayOnly;uniform float refreshWeight;
uniform sampler2D witnessMask0,witnessPhoto0,witnessMask1,witnessPhoto1;
uniform vec3 cameraOffset0,cameraOffset1;uniform mat3 cameraBasis;
out vec4 result;
vec3 observe(vec3 rel,sampler2D maskImage,sampler2D photoImage,out bool visible,out bool confirmed){
  float d=abs(rel.y);vec2 uv=(vec2(1344.,1484.5)+810.*vec2(rel.x,-rel.z)/max(d,.1))/vec2(2688.,1968.);
  bool inside=all(greaterThan(uv,vec2(.001,.0013)))&&all(lessThan(uv,vec2(.999,.9987)))&&d>2.;
  uv.y=(uv.y+(rel.y>0.?1.:0.))*.5;
  float code=floor(texture(maskImage,uv).r*255.+.5),known=(code-2.)*.5;
  visible=inside&&code>.5&&(code<1.5||d<known+.72+.04*d);
  confirmed=inside&&code>=2.&&abs(d-known)<.65+.033*d;
  return texture(photoImage,uv).rgb;
}
float errorRGB(vec3 a,vec3 b){return dot(abs(a-b),vec3(85.));}
void main(){
  vec2 uv=gl_FragCoord.xy/drawing;
  vec4 z=texture(rangeMap,uv),color=texture(surface,uv);
  if(z.a<.9||color.a<(gaussian?.12:.50))discard;
  float depth=z.r*255.+z.g*255./256.;
  vec4 guards[3]=vec4[3](texture(guard0,uv),texture(guard1,uv),texture(guard2,uv));int ahead=0;float nearest=1.e5;
  for(int i=0;i<3;i++){
    if(usable[i]<.5||guards[i].a<.9)continue;
    float old=guards[i].r*255.+guards[i].g*255./256.;
    if(guards[i].b>.52 && old<depth+.16+.008*depth)discard;
    if(guards[i].b<.52)nearest=min(old,nearest);
    if(guards[i].b<.52 && old<depth-1.-.05*depth)ahead++;
  }
  if(ahead>=2||(overlayOnly&&abs(nearest-depth)>=.45+.025*depth))discard;
  vec2 ndc=uv*2.-1.;float radial=depth*length(vec3(ndc/projection,1.));
  vec4 obj=texture(furniture,uv);if(obj.a>.4&&exp2(obj.r*12.)-1.<radial+.24)discard;
  vec3 point=cameraBasis*vec3(ndc/projection,-1.)*depth;
  bool seen0,seen1,exact0,exact1;
  vec3 a=observe(point-cameraOffset0,witnessMask0,witnessPhoto0,seen0,exact0);
  vec3 b=observe(point-cameraOffset1,witnessMask1,witnessPhoto1,seen1,exact1);
  if(!seen0||!seen1||!(exact0||exact1)||errorRGB(a,b)>=24.)discard;
  vec3 paint=gaussian?color.rgb/max(color.a,.001):a;
  if(gaussian&&min(errorRGB(paint,a),errorRGB(paint,b))>=20.)discard;
  gl_FragDepth=clamp(.5*(1.-clipZW.x+clipZW.y/max(.4,depth-.10)),0.,1.);
  result=vec4(paint,overlayOnly?refreshWeight:1.);
}`;
function facadeMesh(adapter,spec,buffer,texture,material){
  const {nx,nz,step,x0,z0,side}=spec,realm=adapter.realm,ranges=new Uint16Array(buffer);
  if(ranges.length!==nx*nz)throw Error('Incomplete elevation mesh '+spec.key);
  const pos=new realm.Float32Array(ranges.length*3),uv=new realm.Float32Array(ranges.length*2);
  const tags=new realm.Float32Array(ranges.length).fill(1),ids=[];
  for(let i=0;i<ranges.length;i++){const x=i%nx,z=Math.floor(i/nx);
    pos[i*3]=x0+x*step;pos[i*3+1]=side*ranges[i]*.01;pos[i*3+2]=z0+z*step;
    uv[2*i]=x/(nx-1);uv[2*i+1]=z/(nz-1);
  }
  const tri=(a,b,c)=>{const lo=Math.min(ranges[a],ranges[b],ranges[c]),hi=Math.max(ranges[a],ranges[b],ranges[c]);
    if(lo>0 && hi-lo<46+.028*lo)ids.push(a,b,c);};
  for(let z=0;z<nz-1;z++)for(let x=0;x<nx-1;x++){const a=z*nx+x;tri(a,a+1,a+nx);tri(a+nx+1,a+nx,a+1);}
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.BufferAttribute(pos,3));geom.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geom.setAttribute('surfaceKind',new THREE.BufferAttribute(tags,1));geom.setIndex(new THREE.BufferAttribute(new realm.Uint32Array(ids),1));
  return new THREE.Mesh(geom,material(texture));
}
export async function installWallElevations(adapter,descriptor,gaussian,texturedMaterial){
  const root=new URL(descriptor.url,location.origin),response=await fetch(new URL('index.json',root));
  if(!response.ok)throw Error('Measured street elevations unavailable');
  const {tiles}=await response.json();if(tiles.length!==descriptor.tiles)throw Error('Incomplete street elevation index');
  const witnessRoot=new URL('../witnesses/',root),witnessIndex=await fetch(new URL('index.json',witnessRoot));
  if(!witnessIndex.ok)throw Error('Missing facade camera index');
  const {cameras}=await witnessIndex.json();if(cameras.length!==descriptor.witnessCameras)throw Error('Incomplete facade camera index');
  const world=new THREE.Scene(),screen=new THREE.Scene(),screenCamera=new THREE.Camera(),r=adapter.app.renderer;
  const texloader=new THREE.TextureLoader(),cache=new Map(),jobs=new Map(),size=new THREE.Vector2();
  const uniforms={gaussian:{value:gaussian},overlayOnly:{value:false},refreshWeight:{value:1}};
  for(const k of ['surface','rangeMap','guard0','guard1','guard2','furniture'])uniforms[k]={value:null};
  for(const k of ['drawing','projection','clipZW'])uniforms[k]={value:new THREE.Vector2()};
  uniforms.usable={value:new THREE.Vector3()};
  uniforms.cameraBasis={value:new THREE.Matrix3()};
  for(let i=0;i<2;i++){
    uniforms['witnessMask'+i]={value:null};uniforms['witnessPhoto'+i]={value:null};
    uniforms['cameraOffset'+i]={value:new THREE.Vector3()};
  }
  const shader=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms,transparent:true,depthWrite:false,depthTest:gaussian,toneMapped:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:wallFragment});
  const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.BufferAttribute(new adapter.realm.Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  screen.add(new THREE.Mesh(geom,shader));
  let desired=new Set(),eye=Infinity,revision=0,lastKey='',target=null,accum=null,dead=false,error=null;
  let selected=[],readyForOverlay=false;
  const photos=new Map(),photoJobs=new Map();
  function dropPhoto(pair){for(const texture of pair)texture.dispose();}
  function loadPhoto(q){
    if(photos.has(q.key))return Promise.resolve();
    if(photoJobs.has(q.key))return photoJobs.get(q.key);
    const promise=Promise.all(['.png','.jpg'].map(ext=>texloader.loadAsync(new URL(q.key+ext,witnessRoot).href))).then(pair=>{
      if(dead||!selected.some(v=>v.key===q.key)){dropPhoto(pair);return;}
      for(const [i,t] of pair.entries()){
        t.flipY=false;t.colorSpace=THREE.NoColorSpace;t.generateMipmaps=false;
        t.minFilter=t.magFilter=i?THREE.LinearFilter:THREE.NearestFilter;t.needsUpdate=true;
      }
      photos.set(q.key,pair);
    }).finally(()=>photoJobs.delete(q.key));
    photoJobs.set(q.key,promise);return promise;
  }
  function destroy(obj){
    obj.geometry.dispose();const g=obj.userData.archGaussian;
    if(g){g.depth.dispose();g.color.dispose();}else{obj.material.uniforms.photograph.value.dispose();obj.material.dispose();}
  }
  async function bytes(part){const q=await fetch(new URL(part,root));if(!q.ok)throw Error('Missing elevation '+part);return q.arrayBuffer();}
  function load(t){
    if(cache.has(t.key))return Promise.resolve();
    if(jobs.has(t.key))return jobs.get(t.key);
    const job=(async()=>{
      let obj;
      if(gaussian)obj=gaussianSurfaceMesh(adapter,t,await bytes(t.key+'.gsb'));
      else{
        const [b,im]=await Promise.all([bytes(t.key+'.bin'),texloader.loadAsync(new URL(t.key+'.webp',root).href)]);
        im.flipY=false;im.colorSpace=THREE.NoColorSpace;im.anisotropy=Math.min(6,r.capabilities.getMaxAnisotropy());im.needsUpdate=true;
        obj=facadeMesh(adapter,t,b,im,texturedMaterial);
      }
      if(dead||!desired.has(t.key)){destroy(obj);return;}
      world.add(obj);cache.set(t.key,obj);revision++;
    })().finally(()=>jobs.delete(t.key));
    jobs.set(t.key,job);return job;
  }
  function select(cam){
    if(dead||Math.abs(cam.position.x-eye)<.60)return;
    eye=cam.position.x;const local=tiles.filter(t=>Math.abs(t.x0+8.10-eye)<64);
    const near=[...cameras].sort((a,b)=>Math.abs(a.eye[0]-eye)-Math.abs(b.eye[0]-eye));
    selected=[near[0],near.find(q=>Math.abs(q.eye[0]-near[0].eye[0])>1.6)];
    for(const [id,pair] of photos)if(!selected.some(q=>q.key===id)){dropPhoto(pair);photos.delete(id);}
    for(const q of selected)loadPhoto(q).catch(e=>{error=String(e);console.error(e);});
    desired=new Set(local.map(t=>t.key));
    for(const [id,obj] of cache)if(!desired.has(id)){world.remove(obj);destroy(obj);cache.delete(id);revision++;}
    for(const t of local)if(!cache.has(t.key)&&!jobs.has(t.key))load(t).catch(e=>{error=String(e);console.error(e);});
  }
  async function prepare(cam){select(cam);await Promise.all([...jobs.values(),...selected.map(loadPhoto)]);if(error)throw Error(error);}
  function draw(original,cam,refs,w,h){
    readyForOverlay=false;
    select(cam);if(!cache.size||selected.length!==2||!selected.every(q=>photos.has(q.key)))return;
    if(!target||target.width!==w||target.height!==h){
      target?.dispose();accum?.dispose();target=new THREE.WebGLRenderTarget(w,h,{count:2,depthBuffer:true,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
      if(gaussian)accum=new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
      lastKey='';
    }
    const key=[revision,...cam.matrixWorld.elements,...cam.projectionMatrix.elements].join('/');
    if(key!==lastKey){
      if(gaussian)for(const obj of cache.values()){const g=obj.userData.archGaussian;g.uniforms.viewport.value.set(w,h);obj.material=g.depth;}
      r.setRenderTarget(target);r.setClearColor(0,0);r.clear(true,true,false);original.call(r,world,cam);
      if(gaussian){
        for(const obj of cache.values()){const g=obj.userData.archGaussian;obj.material=g.color;g.uniforms.depthMap.value=target.textures[1];}
        r.setRenderTarget(accum);r.clear(true,false,false);original.call(r,world,cam);
      }
      r.setRenderTarget(null);lastKey=key;
    }
    uniforms.surface.value=gaussian?accum.texture:target.textures[0];uniforms.rangeMap.value=target.textures[1];
    for(let i=0;i<3;i++)uniforms['guard'+i].value=refs['z'+i].value;
    uniforms.furniture.value=refs.furniture.value;uniforms.usable.value.copy(refs.usable.value);
    uniforms.drawing.value.copy(refs.sizePx.value);uniforms.projection.value.copy(refs.projection.value);uniforms.clipZW.value.copy(refs.clipZW.value);
    uniforms.cameraBasis.value.copy(refs.cameraBasis.value);
    const gap=Math.abs(cam.position.x-selected[0].eye[0]),oldGap=Math.max(.05,Math.min(
      Math.abs(refs.offset0.value.x),Math.abs(refs.offset1.value.x),Math.abs(refs.offset2.value.x)));
    uniforms.refreshWeight.value=.38+.62*Math.max(Math.exp(-((gap/.8)**2)),1-(gap/oldGap)**2);
    selected.forEach((q,i)=>{
      const [mask,photo]=photos.get(q.key);
      uniforms['witnessMask'+i].value=mask;uniforms['witnessPhoto'+i].value=photo;
      uniforms['cameraOffset'+i].value.fromArray(q.eye).sub(cam.position);
    });
    uniforms.overlayOnly.value=false;original.call(r,screen,screenCamera);
    readyForOverlay=(Math.abs(refs.offset0.value.z)+Math.abs(refs.offset1.value.z)+Math.abs(refs.offset2.value.z))/3<=2.;
  }
  function refresh(original){
    if(!readyForOverlay||!descriptor.refresh?.includes(gaussian?'gaussian':'hybrid'))return;
    uniforms.overlayOnly.value=true;original.call(r,screen,screenCamera);
  }
  function dispose(){dead=true;for(const obj of cache.values())destroy(obj);cache.clear();for(const pair of photos.values())dropPhoto(pair);photos.clear();target?.dispose();accum?.dispose();geom.dispose();shader.dispose();}
  return {prepare,draw,refresh,dispose,snapshot:()=>({tiles:[...cache.keys()],witnesses:selected.filter(q=>photos.has(q.key)).map(q=>q.key),refresh:descriptor.refresh?.includes(gaussian?'gaussian':'hybrid')??false,appliesRefresh:readyForOverlay&&!gaussian,refreshWeight:uniforms.refreshWeight.value,representation:gaussian?'world-gaussians':'world-meshes',error})};
}
