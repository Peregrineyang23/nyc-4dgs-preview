import {installRoofWitnesses} from './registered-roof-edge.mjs';
import * as THREE from 'three';
import {skyVertexShader} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/sky-background.mjs';

const fragmentShader=`
uniform sampler2D bounds, originalFrame;
uniform vec2 frameSize;
uniform vec2 bankSize,slot;
uniform vec3 eyeA,eyeB,rightA,rightB,upA,upB,forwardA,forwardB;
uniform vec2 focal;
uniform float mixAB,routeConfidence;
varying vec3 direction;
vec3 sampleOpening(vec2 px,float bank){
  vec2 uv=px-vec2(405.,-110.);
  if(any(lessThan(uv,vec2(.5)))||any(greaterThan(uv,vec2(346.5,364.5))))return vec3(0.,240.,0.);
  vec2 offset=vec2(mod(bank,4.),floor(bank/4.))*vec2(347.,365.);
  vec3 data=texture2D(bounds,(offset+uv)/bankSize).rgb;
  return vec3(data.r,24.*exp2(data.g*log2(1900./24.)),data.b);
}
vec2 projectRay(vec3 d,vec3 r,vec3 u,vec3 f){
  float z=max(.0001,dot(d,f));
  return vec2(576.*(1.+focal.x*dot(d,r)/z),400.*(1.-focal.y*dot(d,u)/z));
}
float opening(vec3 ray,vec3 eye,vec3 r,vec3 u,vec3 f,float bank){
  vec3 rel=cameraPosition-eye;
  float forward=dot(ray,f);
  if(forward<.45)return 0.;
  vec2 px=projectRay(ray,r,u,f);
  for(int i=0;i<2;i++){
    float depth=sampleOpening(px,bank).y;
    px=projectRay(rel+ray*((depth-dot(rel,f))/forward),r,u,f);
  }
  vec3 evidence=sampleOpening(px,bank);
  return mix(min(evidence.x,evidence.z),evidence.x,smoothstep(0.,.0009,ray.z));
}
void main(){
  vec3 d=normalize(direction);
  if(routeConfidence<.002 || d.z<-.038)discard;
  float a=opening(d,eyeA,rightA,upA,forwardA,slot.x);
  float b=opening(d,eyeB,rightB,upB,forwardB,slot.y);
  float k=mix(a,b,mixAB)*routeConfidence;
  if(frameSize.x<1.)discard;
  vec2 st=gl_FragCoord.xy/frameSize;
  vec2 dx=vec2(2.5/frameSize.x,0.),dy=vec2(0.,2.5/frameSize.y);
  vec3 lum=vec3(.2126,.7152,.0722);
  float center=dot(texture2D(originalFrame,st).rgb,lum);
  float l=dot(texture2D(originalFrame,st-dx).rgb,lum),r=dot(texture2D(originalFrame,st+dx).rgb,lum);
  float u=dot(texture2D(originalFrame,st+dy).rgb,lum),b0=dot(texture2D(originalFrame,st-dy).rgb,lum);
  float horizontal=min(u,b0)-center,vertical=min(l,r)-center;
  float ridge=max(vertical*(1.-smoothstep(.04,.16,min(abs(u-center),abs(b0-center)))),
                  horizontal*(1.-smoothstep(.04,.16,min(abs(l-center),abs(r-center)))));
  k*=1.-mix(1.,.4,smoothstep(.7,.98,k))*smoothstep(.095,.25,ridge)*(1.-smoothstep(.39,.62,center));
  if(k<.003)discard;
  float h=asin(clamp(d.z,0.,1.))/1.57079632679;
  gl_FragColor=vec4(mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,h))/255.,k);
}`;

export async function installRouteSkyline(adapter, parent,clean){
  const base=new URL('./',import.meta.url);
  const response=await fetch(new URL('route-bounds.json',base));
  if(!response.ok)throw Error('路线天际线数据加载失败');
  const spec=await response.json();
  const img=await new THREE.TextureLoader().loadAsync(new URL('route-bounds.png',base).href);
  let tex;
  try{adapter.check();tex=adapter.nativeTexture(img);}finally{img.dispose();}
  tex.flipY=false;tex.colorSpace=THREE.NoColorSpace;tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.generateMipmaps=false;
  const anchors=spec.anchors;
  const uniforms={originalFrame:clean.frame,frameSize:clean.frameSize,bounds:{value:tex},bankSize:{value:spec.size},slot:{value:[0,1]},focal:{value:spec.focal},mixAB:{value:0},routeConfidence:{value:0}};
  for(const suffix of ['A','B'])for(const name of ['eye','right','up','forward'])uniforms[name+suffix]={value:[0,0,0]};
  const material=new adapter.ShaderMaterial({uniforms,vertexShader:skyVertexShader,fragmentShader,side:THREE.BackSide,depthTest:false,depthWrite:false,transparent:true,toneMapped:false});
  const layer=new adapter.Mesh(parent.geometry.clone(),material);
  layer.name='Photographed route skyline';layer.frustumCulled=false;layer.renderOrder=1002;
  layer.onBeforeRender=(_renderer,_scene,camera)=>{
    const xyz=camera.matrixWorld.elements;
    let nearest=Infinity,section=0,along=0;
    for(let i=0;i<anchors.length-1;i++){
      const a=anchors[i].eye,b=anchors[i+1].eye;
      const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],x=xyz[12]-a[0],y=xyz[13]-a[1],z=xyz[14]-a[2];
      const t=Math.max(0,Math.min(1,(dx*x+dy*y+dz*z)/Math.max(.00001,dx*dx+dy*dy+dz*dz)));
      const dist=Math.hypot(x-t*dx,y-t*dy,z-t*dz);
      if(dist<nearest){nearest=dist;section=i;along=t;}
    }
    const a=anchors[section],b=anchors[section+1];
    for(const name of ['eye','right','up','forward']){uniforms[name+'A'].value=a[name];uniforms[name+'B'].value=b[name];}
    uniforms.slot.value=[section,section+1];uniforms.mixAB.value=along;
    uniforms.routeConfidence.value=1.-THREE.MathUtils.smoothstep(nearest,.85,2.9);
  };
  parent.add(layer);
  const releaseWitnesses=await installRoofWitnesses(adapter,parent,uniforms,true);
  return {dispose(){releaseWitnesses();layer.removeFromParent();layer.geometry.dispose();material.dispose();tex.dispose();}};
}
