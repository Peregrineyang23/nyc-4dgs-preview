import * as THREE from 'three';
import {skyVertexShader} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/sky-background.mjs';

const fragment = `
uniform sampler2D clearMap;
uniform vec2 grid;
uniform vec3 eye0,eye1,eye2,slots;
uniform float influence;
varying vec3 direction;
float clearance(vec3 d,float slot){
  float el=asin(clamp(d.z,-1.,1.));
  if(el<-.06)return 0.;
  vec2 tile=vec2(mod(slot,grid.x),floor(slot/grid.x));
  vec2 uv=vec2(fract(.5+atan(d.y,d.x)/6.28318530718),clamp((el+.07)/1.64079632679,.5/256.,1.-.5/256.));
  uv.x=clamp(uv.x,.5/1024.,1.-.5/1024.);
  return texture2D(clearMap,(tile+uv)/grid).r*(255./1024.);
}
float witness(vec3 ray,vec3 observer,float slot){
  vec3 delta=cameraPosition-observer;
  float far=clearance(ray,slot);
  if(far<.002)return 0.;
  float gap=length(delta);
  if(gap<.1)return smoothstep(.003,.017,far);
  // Along a ray the direction in a second camera describes a single great-circle interval.
  // Consecutive measured angular clearances must overlap over that complete interval.
  vec3 prev=ray;float minimum=far;
  for(int i=0;i<7;i++){
    float depth=280.*exp2(-float(i));
    vec3 offset=delta+ray*depth;
    if(dot(offset,offset)<1.)return 0.;
    vec3 next=normalize(offset);
    float near=clearance(next,slot);
    if(near<.002)return 0.;
    float arc=2.*asin(clamp(.5*length(prev-next),0.,1.));
    minimum=min(minimum,min(near,near+far-arc-.002));
    if(minimum<.0006)return 0.;
    prev=next;far=near;
  }
  return smoothstep(.0015,.014,minimum);
}
void main(){
  vec3 ray=normalize(direction);if(ray.z<.018||influence<=.001)discard;
  float a=witness(ray,eye0,slots.x);if(a<.003)discard;
  float b=witness(ray,eye1,slots.y),c=witness(ray,eye2,slots.z);
  float w=a*max(b,c)*influence;if(w<.003)discard;
  float h=asin(clamp(ray.z,0.,1.))/1.5707963268;
  gl_FragColor=vec4(mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,h))/255.,w);
}`;
export async function installOpenDirections(adapter,parent){
  const load=await fetch(new URL('measured-open-directions.json',import.meta.url));
  if(!load.ok)throw Error('无法读取实拍天空方向');
  const s=await load.json(),image=await new THREE.TextureLoader().loadAsync(new URL('measured-open-directions.png',import.meta.url).href);
  let map;try{adapter.check();map=adapter.nativeTexture(image);}finally{image.dispose();}
  map.flipY=false;map.colorSpace=THREE.NoColorSpace;map.generateMipmaps=false;map.minFilter=map.magFilter=THREE.LinearFilter;map.needsUpdate=true;
  const uniforms={clearMap:{value:map},grid:{value:s.grid},slots:{value:[0,1,2]},influence:{value:0}};
  for(let i=0;i<3;i++)uniforms['eye'+i]={value:[0,0,0]};
  const mat=new adapter.ShaderMaterial({uniforms,vertexShader:skyVertexShader,fragmentShader:fragment,side:THREE.BackSide,depthTest:false,depthWrite:false,transparent:true,toneMapped:false});
  const layer=new adapter.Mesh(parent.geometry.clone(),mat);layer.name='Photographically confirmed open air';layer.renderOrder=1004;layer.frustumCulled=false;
  const pool=s.centres.map((p,i)=>({p,i,d:0}));let last=[NaN,NaN,NaN];
  layer.onBeforeRender=(_r,_s,cam)=>{
    const e=cam.matrixWorld.elements,x=e[12],y=e[13],z=e[14];
    if(x===last[0]&&y===last[1]&&z===last[2])return;
    last=[x,y,z];
    for(const row of pool)row.d=Math.hypot(row.p[0]-x,row.p[1]-y,row.p[2]-z);
    pool.sort((a,b)=>a.d-b.d);
    uniforms.influence.value=1.-THREE.MathUtils.smoothstep(pool[0].d,10.,24.);
    for(let i=0;i<3;i++){uniforms['eye'+i].value=pool[i].p;uniforms.slots.value[i]=pool[i].i;}
  };
  parent.add(layer);return ()=>{layer.removeFromParent();layer.geometry.dispose();mat.dispose();map.dispose();};
}

