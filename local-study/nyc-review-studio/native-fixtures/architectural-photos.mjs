import {gaussianSurfaceMesh} from './architectural-surfels.mjs';
import * as THREE from 'three';

const vertex=`attribute float surfaceKind;
varying vec2 tc; varying float kind; varying float z;
void main(){tc=uv;kind=surfaceKind;vec4 mv=viewMatrix*modelMatrix*vec4(position,1.);z=-mv.z;gl_Position=projectionMatrix*mv;}`;
const fragment=`uniform sampler2D photograph;varying vec2 tc;varying float kind,z;
layout(location=0) out vec4 color;layout(location=1) out vec4 geometry;
void main(){
  vec4 photo=texture(photograph,tc);
  if((kind<1.5&&photo.a<.76)||(kind>1.5&&(photo.a<.32||photo.a>.70)))discard;
  float code=clamp(floor(z*256.+.5),1.,65535.);
  color=vec4(photo.rgb,1.);geometry=vec4(floor(code/256.)/255.,mod(code,256.)/255.,kind/3.,1.);
}`;
const composite=`uniform sampler2D im0,im1,im2,z0,z1,z2,furniture;uniform vec2 sizePx,projection,clipZW;
uniform bool gaussianPass;uniform vec3 offset0,offset1,offset2;uniform mat3 cameraBasis;uniform vec3 usable;
out vec4 result;
void main(){
 vec2 st=gl_FragCoord.xy/sizePx;vec2 ndc=st*2.-1.;
 vec3 dir=cameraBasis*normalize(vec3(ndc/projection,-1.));
 vec4 geo[3]=vec4[3](texture(z0,st),texture(z1,st),texture(z2,st));
 vec3 offsets[3]=vec3[3](offset0,offset1,offset2);
 bool raised=(abs(offset0.z)+abs(offset1.z)+abs(offset2.z))/3.>2.;
 vec4 painted[3]=vec4[3](texture(im0,st),texture(im1,st),texture(im2,st));vec3 colors[3];for(int i=0;i<3;i++)colors[i]=painted[i].rgb/(gaussianPass?max(.001,painted[i].a):1.);
 float d[3];float nearWall=10000.,guard=10000.;
 for(int i=0;i<3;i++){
   d[i]=geo[i].r*255.+geo[i].g*(255./256.);
   if(usable[i]<.5||geo[i].a<.9||d[i]<.4)continue;
   if(geo[i].b>.52)guard=min(guard,d[i]);else nearWall=min(nearWall,d[i]);
 }
 vec3 aligned=vec3(0.);for(int i=0;i<3;i++){vec3 v=offsets[i];float lateral=length(v-dot(v,dir)*dir);aligned[i]=1./(1.+.32*lateral*lateral+.11*dot(v,v));}
 for(int i=0;i<3;i++){int j=(i+1)%3,k=(i+2)%3;
   if(usable[i]*usable[j]*usable[k]>.5&&geo[i].a>.9&&geo[j].a>.9&&geo[k].a>.9&&max(geo[j].b,geo[k].b)<.52&&geo[i].b<.52&&
      d[i]==nearWall&&min(d[j],d[k])-d[i]>1.8+.085*d[i]&&abs(d[j]-d[k])<.55+.035*d[j]&&aligned[i]<.72*max(aligned[j],aligned[k]))nearWall=min(d[j],d[k]);
 }
 if(raised)for(int i=0;i<3;i++){int j=(i+1)%3,k=(i+2)%3;
   if(usable[i]*usable[j]*usable[k]>.5&&min(geo[i].a,min(geo[j].a,geo[k].a))>.9&&max(geo[i].b,max(geo[j].b,geo[k].b))<.52&&
      d[i]==nearWall&&min(d[j],d[k])-d[i]>1.+.05*d[i]&&abs(d[j]-d[k])<.48+.024*d[j]&&length(colors[j]-colors[k])<.19)nearWall=min(d[j],d[k]);
 }
 if(nearWall>9000.||guard<nearWall+max(.12,.008*nearWall))discard;
 vec4 fg=texture(furniture,st);float radial=nearWall*length(vec3(ndc/projection,1.));
 if(fg.a>.4&&exp2(fg.r*12.)-1.<radial+.24)discard;
 float total=0.;vec3 rgb=vec3(0.);float depth=0.;float best=0.;int primary=0;
 float weights[3];
 for(int i=0;i<3;i++){
   float gap=abs(d[i]-nearWall);
   float weightAlignment=aligned[i];
   float eligible=usable[i]*step(.9,geo[i].a)*(1.-step(.52,geo[i].b))*(1.-smoothstep(.45+.018*nearWall,1.0+.055*nearWall,gap));
   weights[i]=eligible*weightAlignment*weightAlignment*(gaussianPass?step(.12,painted[i].a):1.);if(weights[i]>best){best=weights[i];primary=i;}
 }
 if(best<.0000002)discard;
 if(raised){
   int count=0,consistent=0;
   for(int i=0;i<3;i++)if(usable[i]>.5&&geo[i].a>.9&&geo[i].b<.52&&abs(d[i]-d[primary])<.58+.031*d[primary]){
     count++;if(length(colors[i]-colors[primary])<.23)consistent++;
   }
   if(consistent<2){
     if(count<2)discard;
     vec2 one=1./vec2(textureSize(z0,0));vec2 steps[4]=vec2[4](vec2(one.x,0.),vec2(-one.x,0.),vec2(0.,one.y),vec2(0.,-one.y));
     for(int n=0;n<4;n++){vec2 uv=st+steps[n];vec4 adj=primary==0?texture(z0,uv):(primary==1?texture(z1,uv):texture(z2,uv));
       if(adj.a<.9||adj.b>.52||abs(adj.r*255.+adj.g*(255./256.)-d[primary])>=.32+.026*d[primary])discard;}
   }
 }
 for(int i=0;i<3;i++){
   // Across depth or colour edges, a single photograph preserves one window profile.
   float difference=length(colors[i]-colors[primary]);float w=weights[i]*(1.-.95*smoothstep(.055,.22,difference));
   total+=w;rgb+=w*colors[i];depth+=w*d[i];
 }
 if(total<=0.)discard;depth/=total;
 gl_FragDepth=clamp(.5*(1.-clipZW.x+clipZW.y/max(.4,depth-min(.55,.012*depth))),0.,1.);
 result=vec4(rgb/total,1.);
}`;

function surfaceMesh(adapter,spec,description,code,map){
 const {nx,ny,az,top,bottom}=spec,realm=adapter.realm,n=nx*ny;
 const pos=new realm.Float32Array(n*3),uv=new realm.Float32Array(n*2),kind=new realm.Float32Array(n);
 const values=new Float32Array(n),indices=[];
 for(let i=0;i<n;i++){
   const x=i%nx/(nx-1),y=Math.floor(i/nx)/(ny-1),a=(-az+2*az*x)*Math.PI/180,e=(top+(bottom-top)*y)*Math.PI/180;
   const range=(code[i]&32767)/100;values[i]=range;kind[i]=range>0?1+(code[i]>>15):0;
   pos[3*i]=description.eye[0]+range*Math.sin(a)*Math.cos(e);
   pos[3*i+1]=description.eye[1]+description.side*range*Math.cos(a)*Math.cos(e);
   pos[3*i+2]=description.eye[2]+range*Math.sin(e);uv[2*i]=x;uv[2*i+1]=y;
 }
 function tri(a,b,c){
   if(!kind[a]||kind[a]!==kind[b]||kind[a]!==kind[c])return;
   const lo=Math.min(values[a],values[b],values[c]),hi=Math.max(values[a],values[b],values[c]);
   if(hi-lo<.52+.060*lo)indices.push(a,b,c);
 }
 for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){const i=y*nx+x;tri(i,i+1,i+nx);tri(i+nx+1,i+nx,i+1);}
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.setAttribute('surfaceKind',new THREE.BufferAttribute(kind,1));
 g.setIndex(new THREE.BufferAttribute(new realm.Uint32Array(indices),1));
 const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,fragmentShader:fragment,uniforms:{photograph:{value:map}},side:THREE.DoubleSide,depthWrite:true,depthTest:true,toneMapped:false});
 return new THREE.Mesh(g,material);
}
export async function installArchitecturalPhotos(adapter,base,gaussians=false){
 const root=new URL(base,location.origin);
 const response=await fetch(new URL('index.json',root));if(!response.ok)throw Error('Missing calibrated facade photographs');
 const spec=await response.json(),stations=new Map(),cache=new Map(),jobs=new Map();
 for(const view of spec.views){if(!stations.has(view.station))stations.set(view.station,[]);stations.get(view.station).push(view);}
 const {app}=adapter,r=app.renderer,textureLoader=new THREE.TextureLoader(),screen=new THREE.Scene(),camera=new THREE.Camera();
 const elevations=adapter.wallElevations?await (await import('./wall-elevations.mjs')).installWallElevations(adapter,adapter.wallElevations,gaussians,
   photograph=>new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,fragmentShader:fragment,
     uniforms:{photograph:{value:photograph}},side:THREE.DoubleSide,depthWrite:true,depthTest:true,toneMapped:false})):null;
 const observed=adapter.observedFrontages?await (await import('./observed-frontages.mjs')).installObservedFrontages(adapter,adapter.observedFrontages,gaussians):null;
 const uniforms={gaussianPass:{value:gaussians}};
 for(const k of ['im0','im1','im2','z0','z1','z2','furniture'])uniforms[k]={value:null};
 for(const k of ['offset0','offset1','offset2','usable'])uniforms[k]={value:new THREE.Vector3()};
 for(const k of ['sizePx','projection','clipZW'])uniforms[k]={value:new THREE.Vector2()};
 uniforms.cameraBasis={value:new THREE.Matrix3()};
 const mat=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:composite,uniforms,depthTest:gaussians,depthWrite:false,toneMapped:false});
 const triangle=new THREE.BufferGeometry();triangle.setAttribute('position',new THREE.BufferAttribute(new adapter.realm.Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));screen.add(new THREE.Mesh(triangle,mat));
 let dead=false,revision=0,lastKey='',selection=[],targets=[],accum=[],w=0,h=0,wanted=new Set(),requestedAt=Infinity,error=null;
 const destroy=group=>group.traverse(o=>{if(o.isMesh){o.geometry.dispose();const g=o.userData.archGaussian;if(g){g.depth.dispose();g.color.dispose();}else{o.material.uniforms.photograph.value.dispose();o.material.dispose();}}});
 async function load(s){
   if(cache.has(s))return cache.get(s);if(jobs.has(s))return jobs.get(s);
   const job=(async()=>{const group=new THREE.Scene();
     try{for(const v of stations.get(s)){
       if(gaussians){
         const rsp=await fetch(new URL(v.key+'.gsb',root));if(!rsp.ok)throw Error('Missing architectural Gaussians '+v.key);
         group.add(gaussianSurfaceMesh(adapter,v,await rsp.arrayBuffer()));continue;
       }
       const [buffer,tex]=await Promise.all([fetch(new URL(v.key+'.bin',root)).then(r=>{if(!r.ok)throw Error('Missing facade range '+v.key);return r.arrayBuffer();}),textureLoader.loadAsync(new URL(v.key+'.webp',root).href)]);
       tex.flipY=false;tex.colorSpace=THREE.NoColorSpace;tex.anisotropy=Math.min(6,r.capabilities.getMaxAnisotropy());tex.needsUpdate=true;
       group.add(surfaceMesh(adapter,spec,v,new Uint16Array(buffer),tex));
     }
     if(dead||!wanted.has(s)){destroy(group);return null;}
     cache.set(s,group);revision++;return group;
     }catch(e){destroy(group);throw e;}
   })().finally(()=>jobs.delete(s));
   jobs.set(s,job);return job;
 }
 function select(cam){
   if(Math.abs(cam.position.x-requestedAt)<.18)return;
   requestedAt=cam.position.x;
   const near=[...stations.keys()].sort((a,b)=>Math.abs(stations.get(a)[0].eye[0]-requestedAt)-Math.abs(stations.get(b)[0].eye[0]-requestedAt));
   selection=near.slice(0,3);wanted=new Set(near.slice(0,5));
   for(const [s,obj] of cache)if(!wanted.has(s)){destroy(obj);cache.delete(s);revision++;}
   for(const s of selection)if(!cache.has(s)&&!jobs.has(s))load(s).catch(e=>{error=String(e);console.error(e);});
 }
 async function prepare(cam){select(cam);await Promise.all([...selection.map(load),elevations?.prepare(cam),observed?.prepare(cam)]);if(error)throw Error(error);}
 function draw(original,cam,mask,size){
   select(cam);if(!mask)return;
   const loaded=selection.filter(s=>cache.has(s));if(!loaded.length)return;
   const scale=Math.min(1,1920/Math.max(size.x,size.y)),nw=Math.max(1,Math.round(size.x*scale)),nh=Math.max(1,Math.round(size.y*scale));
   if(nw!==w||nh!==h){for(const t of [...targets,...accum])t.dispose();w=nw;h=nh;
     targets=Array.from({length:3},()=>new THREE.WebGLRenderTarget(w,h,{count:2,depthBuffer:true,stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter}));
     if(gaussians)accum=Array.from({length:3},()=>new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,depthBuffer:false,stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter}));
     lastKey='';}
   const key=[revision,...loaded,...cam.matrixWorld.elements,...cam.projectionMatrix.elements].join('/');
   if(key!==lastKey){
     for(let i=0;i<loaded.length;i++){
       const group=cache.get(loaded[i]);
       if(gaussians)for(const obj of group.children){const g=obj.userData.archGaussian;g.uniforms.viewport.value.set(w,h);obj.material=g.depth;}
       r.setRenderTarget(targets[i]);r.setClearColor(0,0);r.clear(true,true,false);original.call(r,group,cam);
       if(gaussians){
         for(const obj of group.children){const g=obj.userData.archGaussian;obj.material=g.color;g.uniforms.depthMap.value=targets[i].textures[1];}
         r.setRenderTarget(accum[i]);r.clear(true,false,false);original.call(r,group,cam);
       }
     }
     r.setRenderTarget(null);lastKey=key;
   }
   for(let i=0;i<3;i++){
     const j=Math.min(i,loaded.length-1);uniforms['im'+i].value=gaussians?accum[j].texture:targets[j].textures[0];uniforms['z'+i].value=targets[j].textures[1];
     uniforms['offset'+i].value.fromArray(stations.get(loaded[j])[0].eye).sub(cam.position);uniforms.usable.value.setComponent(i,i<loaded.length?1:0);
   }
   uniforms.furniture.value=mask;uniforms.sizePx.value.copy(size);
   const p=cam.projectionMatrix.elements;uniforms.projection.value.set(p[0],p[5]);uniforms.clipZW.value.set(p[10],p[14]);uniforms.cameraBasis.value.setFromMatrix4(cam.matrixWorld);
   elevations?.draw(original,cam,uniforms,w,h);
   original.call(r,screen,camera);
   elevations?.refresh(original);
   observed?.draw(original,cam,mask,size);
 }
 function dispose(){dead=true;observed?.dispose();elevations?.dispose();for(const obj of cache.values())destroy(obj);cache.clear();for(const t of [...targets,...accum])t.dispose();triangle.dispose();mat.dispose();}
 await prepare(app.ctl.camera);
 return {prepare,draw,dispose,snapshot:()=>({stations:selection.filter(s=>cache.has(s)),resident:cache.size,representation:gaussians?"oriented-gaussians":"textured-surfaces",elevations:elevations?.snapshot(),observed:observed?.snapshot(),error})};
}
