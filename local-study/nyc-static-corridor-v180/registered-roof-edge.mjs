import * as THREE from 'three';
import {skyVertexShader} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/sky-background.mjs';

const fragment = `
uniform sampler2D facadePhoto, edgeDepth, wallSupport, displayedFrame;
uniform vec2 frameSize, bankSize, slot, focal;
uniform vec3 eyeA, eyeB, rightA, rightB, upA, upB, forwardA, forwardB;
uniform float mixAB, routeConfidence, useSky;
varying vec3 direction;
vec2 project(vec3 p, vec3 r, vec3 u, vec3 f) {
  float z=max(.001,dot(p,f));
  return vec2(576.*(1.+focal.x*dot(p,r)/z),400.*(1.-focal.y*dot(p,u)/z));
}
vec2 texel(vec2 p,float bank) {
  vec2 origin=vec2(mod(bank,4.), floor(bank/4.))*vec2(347.,365.);
  return (origin+clamp(p-vec2(405.,-110.),vec2(.5),vec2(346.5,364.5)))/bankSize;
}
void lookup(vec3 ray,vec3 eye,vec3 r,vec3 u,vec3 f,float bank,out vec4 face,out float sky,out vec4 detail) {
  face=vec4(0.);sky=0.;detail=vec4(0.);
  float aim=dot(ray,f);if(aim<.55)return;
  vec3 delta=cameraPosition-eye;
  vec2 p=project(ray,r,u,f);float shift=0.;
  for(int i=0;i<3;i++) {
    vec2 code=texture2D(edgeDepth,texel(p,bank)).rg;
    float z=20.*exp2(dot(code,vec2(256.,1.))/257.*log2(3300./20.));
    vec2 next=project(delta+ray*((z-dot(delta,f))/aim),r,u,f);
    shift=length(next-p);p=next;
  }
  if(p.x<405.5||p.x>751.5||p.y<.5||p.y>243.)return;
  vec2 uv=texel(p,bank);face=texture2D(facadePhoto,uv);
  float confidence=1.-smoothstep(.8,3.8,shift);
  vec4 data=texture2D(edgeDepth,uv);face.a*=confidence;sky=data.b*confidence;detail=texture2D(wallSupport,uv); detail.a*=confidence;
}
uniform sampler2D transitionData, stereoColor, stereoSurface;
vec2 stereoUV(vec2 point,float bank){
  vec2 size=vec2(306.,221.);
  return (vec2(mod(bank,4.),floor(bank/4.))*size+
    clamp(point-vec2(424.,22.),vec2(.5),size-.5))/(size*vec2(4.,5.));
}
vec4 stereo(vec3 ray,vec3 eye,vec3 r,vec3 u,vec3 f,float bank,out float sky){
  sky=0.;float aim=dot(ray,f);if(aim<.65)return vec4(0.);
  vec2 p=project(ray,r,u,f),initial=p;vec3 offset=cameraPosition-eye;float change=0.;
  for(int i=0;i<3;i++){
    vec2 enc=texture2D(stereoSurface,stereoUV(p,bank)).rg;
    float depth=20.*exp(log(165.)*dot(enc,vec2(256.,1.))/257.);
    vec2 next=project(offset+ray*((depth-dot(offset,f))/aim),r,u,f);
    change=length(next-p);p=next;
  }
  if(p.x<424.5||p.x>729.5||p.y<22.5||p.y>242.5)return vec4(0.);
  float certainty=(1.-smoothstep(.7,2.6,change))*(1.-smoothstep(7.,17.,length(p-initial)));
  vec2 uv=stereoUV(p,bank);vec4 real=texture2D(stereoColor,uv);
  real.a*=certainty;sky=texture2D(stereoSurface,uv).b*certainty;return real;
}
float lookupTransition(vec3 ray,vec3 eye,vec3 right,vec3 up,vec3 forward,float slotId){
    vec3 baseline=cameraPosition-eye;
    float local=1.-smoothstep(.5,6.5,length(baseline));
    if(local<.005 || dot(ray,forward)<.15)return 0.;
    vec2 px=project(ray,right,up,forward);
    vec2 coord=(px-vec2(438.,30.))/vec2(280.,212.);
    if(min(coord.x,coord.y)<.015||max(coord.x,coord.y)>.985)return 0.;
    vec2 atlas=vec2((coord.x+slotId)*.5,coord.y);
    vec3 stored=texture2D(transitionData,atlas).rgb;
    float enc=dot(stored.rg*255.,vec2(256.,1.))/65535.;
    float depth=20.*exp(enc*log(165.));
    vec2 q=project(ray*(depth/dot(ray,forward))+baseline,right,up,forward);
    vec2 uv=(q-vec2(438.,30.))/vec2(280.,212.);
    if(min(uv.x,uv.y)<.005||max(uv.x,uv.y)>.995)return 0.;
    float parallax=length(q-px);
    return local*(1.-smoothstep(.85,3.8,parallax))*texture2D(transitionData,vec2((uv.x+slotId)*.5,uv.y)).b;
}
void main(){
  if(routeConfidence<.003||frameSize.x<1.)discard;
  vec3 ray=normalize(direction);
  vec4 a,b;float sa,sb;vec4 da,db;
  lookup(ray,eyeA,rightA,upA,forwardA,slot.x,a,sa,da);
  lookup(ray,eyeB,rightB,upB,forwardB,slot.y,b,sb,db);
  float wa=(1.-mixAB)*a.a,wb=mixAB*b.a;
  float wall=wa+wb,sky=mix(sa,sb,mixAB)*useSky;
  sky=max(sky,useSky*max(lookupTransition(ray,vec3(125.472794227,1.987940412,5.082965917),vec3(-0.073580292,-0.997289296,0.000000000),vec3(0.200532858,-0.014795372,0.979575250),vec3(0.976919911,-0.072077433,-0.201077921),0.),lookupTransition(ray,vec3(143.005927255,0.295120927,5.007042867),vec3(-0.024218248,-0.999706695,-0.000000000),vec3(0.201018944,-0.004869755,0.979575250),vec3(0.979287935,-0.023723597,-0.201077921),1.)));
  float airA,airB;
  vec4 realA=stereo(ray,eyeA,rightA,upA,forwardA,slot.x,airA);
  vec4 realB=stereo(ray,eyeB,rightB,upB,forwardB,slot.y,airB);
  float aExposure=(1.-mixAB)*realA.a,bExposure=mixAB*realB.a;
  float photoWeight=aExposure+bExposure,airWeight=mix(airA,airB,mixAB)*useSky;
  if(max(max(wall,sky),max(max(da.a,db.a),max(photoWeight,airWeight)))<.003)discard;
  vec3 color=(wa*a.rgb+wb*b.rgb)/max(wall,.0001);
  float s=asin(clamp(ray.z,0.,1.))/1.5707963268;
  vec3 blue=mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,s))/255.;
  vec3 prev=texture2D(displayedFrame,gl_FragCoord.xy/frameSize).rgb;
  float distanceToBlue=dot(abs(prev-blue),vec3(1./3.));
  float originalWall=wall*(1.-smoothstep(.035,.15,distanceToBlue));
  float confirmedSky=sky*(1.-smoothstep(.01,.33,wall));
  float oldAlpha=min(1.,originalWall+confirmedSky);
  float dwA=(1.-mixAB)*da.a,dwB=mixAB*db.a;
  float detailAlpha=.82*(dwA+dwB)*smoothstep(.055,.15,distanceToBlue)*(1.-smoothstep(.02,.30,sky));
  vec3 detailColor=(dwA*da.rgb+dwB*db.rgb)/max(dwA+dwB,.0001);
  float total=detailAlpha+oldAlpha*(1.-detailAlpha);

  vec3 premul=detailColor*detailAlpha+(originalWall*color+confirmedSky*blue)*(1.-detailAlpha);
  vec3 nativePhoto=(aExposure*realA.rgb+bExposure*realB.rgb)/max(photoWeight,.0001);
  float conflict=smoothstep(.03,.23,min(aExposure,bExposure))*smoothstep(.065,.19,length(realA.rgb-realB.rgb));
  float detailTrust=smoothstep(.58,.92,photoWeight)*(1.-conflict);
  float material=mix(.86,.955,detailTrust)*photoWeight*(1.-conflict)*(1.-smoothstep(.08,.30,airWeight));
  float opening=airWeight*(1.-smoothstep(.035,.21,photoWeight));
  float weight=material+opening;
  premul=(1.-weight)*premul+material*nativePhoto+opening*blue;
  total=weight+(1.-weight)*total;
  if(total<.003)discard;
  gl_FragColor=vec4(premul/total,total*routeConfidence);
}`;

export async function installRoofWitnesses(adapter,parent,shared,useSky){
  async function load(name){
    const src=await new THREE.TextureLoader().loadAsync(new URL(name,import.meta.url).href);
    let tex;try{adapter.check();tex=adapter.nativeTexture(src);}finally{src.dispose();}
    tex.flipY=false;tex.colorSpace=THREE.NoColorSpace;tex.generateMipmaps=false;tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;
    return tex;
  }
  const face=await load('registered-edge-photo.png');
  let depth;
  try{depth=await load('registered-edge-depth.png');}catch(error){face.dispose();throw error;}
  const support=await load("roof-wall-confirmation.png");
  const transition=await load('confirmed-sky-transition.png');
  const stereoColor=await load('stereo-roof-color.png');
  const stereoSurface=await load('stereo-roof-surfaces.png');
  const uniforms={stereoColor:{value:stereoColor},stereoSurface:{value:stereoSurface},transitionData:{value:transition},...shared,wallSupport:{value:support},facadePhoto:{value:face},edgeDepth:{value:depth},displayedFrame:{value:null},frameSize:{value:[0,0]},useSky:{value:useSky?1.:0.}};
  const material=new adapter.ShaderMaterial({uniforms,vertexShader:skyVertexShader,fragmentShader:fragment,side:THREE.BackSide,depthTest:false,depthWrite:false,transparent:true,toneMapped:false});
  const layer=new adapter.Mesh(parent.geometry.clone(),material);
  layer.name='Registered facade and sky boundary';layer.renderOrder=1003;layer.frustumCulled=false;
  layer.onBeforeRender=renderer=>{
    if(renderer.getRenderTarget()||shared.routeConfidence.value<.003){uniforms.frameSize.value=[0,0];return;}
    const {width,height}=renderer.domElement;
    let frame=uniforms.displayedFrame.value;
    if(!frame||frame.image.width!==width||frame.image.height!==height){
      frame?.dispose();frame=new adapter.Texture({width,height});frame.isFramebufferTexture=true;
      frame.magFilter=frame.minFilter=THREE.NearestFilter;frame.generateMipmaps=false;frame.needsUpdate=true;
      uniforms.displayedFrame.value=frame;
    }
    uniforms.frameSize.value=[width,height];renderer.copyFramebufferToTexture(frame);
  };
  parent.add(layer);
  return ()=>{layer.removeFromParent();layer.geometry.dispose();material.dispose();uniforms.displayedFrame.value?.dispose();face.dispose();depth.dispose();support.dispose();transition.dispose();stereoColor.dispose();stereoSurface.dispose();};
}

