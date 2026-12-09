import * as THREE from 'three';

const vertexShader=`
varying vec2 screen;
void main(){screen=position.xy;gl_Position=vec4(screen,0.,1.);}
`;
const fragmentShader=`
varying vec2 screen;
uniform sampler2D skyMap, fixtureMap, nativeFrame; uniform vec2 nativeSize; uniform float foreground;
uniform vec2 grid;uniform sampler2D edgeAtlas,contourConfidence;uniform vec3 edgeSlots;uniform float edgeRows;uniform vec2 edgeAlternates;
uniform vec3 eye, e0,e1,e2, slots,clearColor; uniform vec3 extra0,extra1; uniform vec2 extraSlots;
uniform mat4 pose,invP,forwardVP;uniform vec3 forwardEye;uniform float forwardSlot,forwardRows;uniform sampler2D forwardSky;
vec2 coordinates(vec3 ray,float slot){
  float elev=asin(clamp(ray.z,-1.,1.));
  if(elev<-.124)return vec2(-1.);
  vec2 uv=vec2(fract(.5+atan(ray.y,ray.x)/6.28318530718),clamp((elev+.13)/1.70079632679,.5/246.,1.-.5/246.));
  uv.x=clamp(uv.x,.5/768.,1.-.5/768.);
  return (vec2(mod(slot,grid.x),floor(slot/grid.x))+uv)/grid;
}
vec3 lookup(vec3 ray,float slot){vec2 uv=coordinates(ray,slot);return uv.x<0.?vec3(0.):texture2D(skyMap,uv).rgb;}
float fixture(vec3 ray,float slot){vec2 uv=coordinates(ray,slot);if(uv.x<0.)return 0.;return 1.-smoothstep(.45,3.25,texture2D(fixtureMap,uv).r*64.);}
float distanceAt(vec3 code){return 10.*exp(code.g*log(260.));}
float openAt(vec3 code){return smoothstep(-1.6,2.4,(code.r-.5)*64.);}
float bound(vec3 observer,float slot,vec3 ray,out float interior){
  interior=0.;
  vec3 delta=eye-observer;float baseline=length(delta);vec3 data=lookup(ray,slot);
  if(baseline<.12){interior=smoothstep(.55,.65,data.r);return openAt(data);}
  float t=distanceAt(data),r0=t;
  for(int i=0;i<2;i++){
    float along=dot(delta,ray);
    t=-along+sqrt(max(1.,r0*r0-dot(delta,delta)+along*along));
    if(t<2.)return 0.;
    data=lookup(normalize(delta+ray*t),slot);
    r0=distanceAt(data);
  }
  float center=openAt(data);
  if(foreground>.5){
    float safety=min(data.r,min(lookup(normalize(delta+ray*t*.59),slot).r,lookup(normalize(delta+ray*t*1.7),slot).r));
    interior=smoothstep(.53,.63,safety)*max(data.b,smoothstep(.58,.78,data.r));
  }
  float guard=min(openAt(lookup(normalize(delta+ray*t*.78),slot)),openAt(lookup(normalize(delta+ray*t*1.31),slot)));
  float scale=abs(r0-max(1.,length(delta+ray*t)))/max(12.,r0);
  return mix(guard,min(center,.35*center+.65*guard),data.b)*(1.-.8*smoothstep(.10,.45,scale));
}
float photoCone(vec3 observer,float slot,vec3 ray,out float wire){
  vec3 delta=eye-observer;vec3 raw=lookup(ray,slot);float range=distanceAt(raw);
  vec3 axis=normalize(delta+ray*range);vec3 info=lookup(axis,slot);
  float z=distanceAt(info);float mid=min(info.r,lookup(normalize(delta+ray*z),slot).r);
  float bands=min(lookup(normalize(delta+ray*max(7.,z*.64)),slot).r,lookup(normalize(delta+ray*z*1.55),slot).r);
  float clearance=min(mid,bands);
  wire=max(fixture(axis,slot),fixture(normalize(delta+ray*z),slot));
  return smoothstep(.49,.575,clearance);
}

// A point is empty if multiple registered photographs see unobstructed sky through it.
// Different camera pairs can establish empty space at different ranges along the same ray.
float witness(vec3 ray, float t, vec3 observer,float slot){
  vec3 p=eye-observer+ray*t;
  vec2 uv=coordinates(normalize(p),slot);if(uv.x<0.)return -32.;
  vec3 observed=texture2D(skyMap,uv).rgb;
  float signedMargin=(observed.r-.5)*64.;
  float poleGap=texture2D(fixtureMap,uv).r*64.;
  // Bound angular drift between adjacent log-depth queries. At the horizon angular texels are .008 rad.
  float transverse=length(cross(ray,eye-observer));
  float margin=min(8.,16.*transverse*t/max(dot(p,p),1.));
  // An opaque source pixel can also certify the segment in front of its triangulated roof.
  // Only use measured roof neighborhoods and require substantial clearance in range.
  float depth=distanceAt(observed), dz=length(p);
  float trusted=smoothstep(.40,.72,observed.b)*(1.-smoothstep(9.,26.,max(-signedMargin,0.)));
  float inFront=1.-smoothstep(.44,.71,dz/max(depth,1.));
  float distanceProof=5.*trusted*inFront-1.0;
  return min(max(signedMargin-.75,distanceProof),poleGap-.65)-margin;
}
float clearSection(vec3 ray,float t){
  float a=witness(ray,t,e0,slots.x),b=witness(ray,t,e1,slots.y),c=witness(ray,t,e2,slots.z);
  float pair=max(min(a,b),max(min(a,c),min(b,c)));
  if(pair>=3.)return pair;
  float d=witness(ray,t,extra0,extraSlots.x),e=witness(ray,t,extra1,extraSlots.y);
  // When borrowing farther stations, require three independent clear photographs.
  float twoOther=min(d,e), best=max(a,max(b,c));
  return max(pair,max(min(best,twoOther),min(pair,max(d,e))));
}
float freeRay(vec3 ray){
  float proof=clearSection(ray,3500.);if(proof<.25)return 0.;
  for(int j=0;j<19;j++){
    float t=8.*exp2(.47*float(j));
    proof=min(proof,clearSection(ray,t));if(proof<.25)return 0.;
  }
  return smoothstep(.25,2.25,proof);
}

vec3 forwardSurvey(vec3 point){
  vec4 clip=forwardVP*vec4(point,1.);if(clip.w<4.)return vec3(0.);
  vec2 px=vec2(576.+576.*clip.x/clip.w,400.-400.*clip.y/clip.w)-vec2(424.,22.);
  vec2 st=px/vec2(306.,221.);if(any(lessThan(st,vec2(.005)))||any(greaterThan(st,vec2(.995))))return vec3(0.);
  return texture2D(forwardSky,(vec2(mod(forwardSlot,4.),floor(forwardSlot/4.))+st)/vec2(4.,forwardRows)).rgb;
}
float photographicOpening(vec3 ray){
  float near=distance(eye,forwardEye);if(near>9.)return 0.;
  vec3 a=forwardSurvey(eye+ray*650.);if(a.r<.4)return 0.;
  float refRange=dot(floor(a.gb*255.+.5),vec2(256.,1.))/24.;
  float b=forwardSurvey(eye+ray*max(13.,refRange*.64)).r,c=forwardSurvey(eye+ray*max(23.,refRange*1.42)).r;
  return smoothstep(.56,.90,min(a.r,min(b,c)))*(1.-smoothstep(3.,9.,near));
}
vec4 readContour(float az,float slot){
  float bin=fract(.5+az/6.28318530718)*3072.-.5,base=floor(bin);
  vec2 uv=vec2(fract((base+.5)/3072.),(slot+.5)/edgeRows);
  vec4 a=texture2D(edgeAtlas,uv),b=texture2D(edgeAtlas,vec2(fract(uv.x+1./3072.),uv.y));
  float aa=dot(floor(a.rg*255.+.5),vec2(256.,1.))/32767.*1.85-.15;
  float ab=dot(floor(b.rg*255.+.5),vec2(256.,1.))/32767.*1.85-.15;
  float da=8.*exp(a.b*5.616771),db=8.*exp(b.b*5.616771);
  float valid=step(.002,min(a.a,b.a))*step(abs(aa-ab),.023)*step(abs(log(da/db)),.45);
  float taper=mix(texture2D(contourConfidence,uv).r,texture2D(contourConfidence,vec2(fract(uv.x+1./3072.),uv.y)).r,fract(bin));
  return vec4(mix(aa,ab,fract(bin)),mix(da,db,fract(bin)),max(a.a,b.a)*255./4500.,valid*taper);
}
vec2 transferContour(vec3 source,float slot,vec3 ray){
  if(slot<0.)return vec2(0.,0.);float az=atan(ray.y,ray.x),angle=az,distanceToSource=length(eye-source);
  if(distanceToSource>13.)return vec2(0.,0.);
  vec4 edge;vec3 p;float miss=0.,q=1.;
  for(int j=0;j<3;j++){
    edge=readContour(angle,slot);if(edge.a<.015)return vec2(0.,0.);q=min(q,edge.a);
    p=source+vec3(cos(angle)*cos(edge.x),sin(angle)*cos(edge.x),sin(edge.x))*edge.y-eye;
    if(dot(p.xy,ray.xy)<0.)return vec2(0.,0.);
    miss=atan(sin(az-atan(p.y,p.x)),cos(az-atan(p.y,p.x)));angle+=miss;
  }
  if(abs(miss)>.0045)return vec2(0.,0.);
  float elevation=atan(p.z,length(p.xy));
  return vec2(elevation+edge.z*max(.55,distanceToSource/4.)+.0035,q);
}
float aboveMeasuredRoofs(vec3 ray){
  vec2 a=transferContour(e0,edgeSlots.x,ray),b=transferContour(e1,edgeSlots.y,ray),c=transferContour(e2,edgeSlots.z,ray);
  vec2 d=transferContour(extra0,edgeAlternates.x,ray),e=transferContour(extra1,edgeAlternates.y,ray);
  vec2 samples[5];samples[0]=a;samples[1]=b;samples[2]=c;samples[3]=d;samples[4]=e;
  float sides[5];sides[0]=e0.x;sides[1]=e1.x;sides[2]=e2.x;sides[3]=extra0.x;sides[4]=extra1.x;
  float hi=-2.,lo=2.,w0=0.,w1=0.,w2=0.,left=0.,right=0.;
  for(int j=0;j<5;j++){
    float w=samples[j].y;
    if(w>.015){
      hi=max(hi,samples[j].x);lo=min(lo,samples[j].x);
      if(sides[j]<eye.x)left=max(left,w);else right=max(right,w);
      float c0=max(w0,w),c1=max(w1,min(w0,w));w2=max(w2,min(w1,w));w0=c0;w1=c1;
    }
  }
  float spread=max(0.,hi-lo);
  float trust=max(w2*(1.-smoothstep(.031,.051,spread)),min(left,right)*(1.-smoothstep(.008,.019,spread)));
  return trust*smoothstep(.002,.013,asin(clamp(ray.z,0.,1.))-hi);
}
uniform sampler2D flowVisibility;
uniform vec2 flowGrid;
uniform vec3 f0,f1,f2,f3;
uniform vec4 fSlots;
vec4 fitSky(vec3 dir,float slot){
  float el=asin(clamp(dir.z,-1.,1.));
  if(el<-.125)return vec4(-30.,80.,0.,0.);
  vec2 st=vec2(fract(.5+atan(dir.y,dir.x)/6.28318530718),(el+.13)/1.70079632679);
  st=clamp(st,vec2(.00041,.00126),vec2(.99959,.99874));
  vec4 t=texture2D(flowVisibility,(vec2(mod(slot,flowGrid.x),floor(slot/flowGrid.x))+st)/flowGrid);
  return vec4((t.r*255.-128.)/3.5,4.*exp(t.g*6.10924758276),t.b,t.a*51.);
}
// Intersect the viewer ray with the ranges reconstructed beside the photographed edge.
vec3 flowWitness(vec3 src,float slot,vec3 ray){
  vec3 delta=eye-src;float base=length(delta);
  if(base>19.)return vec3(0.);
  vec4 t=fitSky(ray,slot);float z=t.y;float proj=dot(delta,ray);float along=z;
  for(int j=0;j<3;j++){
    along=-proj+sqrt(max(.01,z*z-dot(delta,delta)+proj*proj));
    if(along<2.)return vec3(0.);t=fitSky(normalize(delta+ray*along),slot);z=t.y;
  }
  float drift=abs(length(delta+ray*along)-z)/max(4.,z);
  float tol=mix(.32,.14,smoothstep(.22,.78,t.z));float dz=max(1.3,along*tol);
  vec4 a=fitSky(normalize(delta+ray*max(2.,along-dz)),slot),b=fitSky(normalize(delta+ray*(along+dz)),slot);
  float margin=min(t.x,min(a.x,b.x));float stability=1.-smoothstep(.10,.43,drift);
  float trust=smoothstep(.06,.38,t.z)*stability*(1.-smoothstep(13.,19.,base));
  float wire=min(t.w,min(a.w,b.w));
  float sky=smoothstep(1.4,5.,margin)*trust*smoothstep(1.2,3.8,wire);
  float block=smoothstep(2.,7.,-max(t.x,max(a.x,b.x)))*smoothstep(.19,.66,t.z);
  return vec3(sky,block,margin);
}
float possibleStructure(vec3 observer,float slot,vec3 point,vec3 ray,float t){
  vec3 rel=point-observer;
  float span=length(cross(ray,eye-observer))*t/max(dot(rel,rel),1.);
  // Allow for the length of the depth interval, measured in original chart pixels.
  float guard=2.4+min(9.,24.*span);
  float gap=fitSky(normalize(rel),slot).w;
  return 1.-smoothstep(guard,guard+3.7,gap);
}
float structuralGuard(vec3 ray,vec3 nativeColor,vec3 desired){
  float gate=smoothstep(.012,.055,dot(abs(nativeColor-desired),vec3(1./3.)));
  if(gate<.015)return 0.;
  float best=0.;
  for(int j=0;j<34;j++){
    float t=3.2*exp2(float(j)*.18);vec3 p=eye+ray*t;
    float a=possibleStructure(f0,fSlots.x,p,ray,t),b=possibleStructure(f1,fSlots.y,p,ray,t);
    float c=possibleStructure(f2,fSlots.z,p,ray,t),d=possibleStructure(f3,fSlots.w,p,ray,t);
    best=max(best,max(min(a,b),min(max(a,b),max(c,d))));
    if(best>.99)break;
  }
  return smoothstep(.16,.66,best)*gate;
}
float opticalSky(vec3 ray){
  vec3 a=flowWitness(f0,fSlots.x,ray),b=flowWitness(f1,fSlots.y,ray),c=flowWitness(f2,fSlots.z,ray),d=flowWitness(f3,fSlots.w,ray);
  float bracket=step(0.,(eye.x-f0.x)*(f1.x-eye.x));
  float both=min(a.x,b.x),third=max(c.x,d.x);
  float agreement=both*smoothstep(.08,.58,third)*bracket;
  float contradiction=max(max(a.y,b.y),min(c.y,d.y));return agreement*(1.-contradiction);
}
void main(){
  vec4 pos=invP*vec4(screen,1.,1.);
  vec3 ray=normalize(mat3(pose)*pos.xyz);
  if(ray.z<.005)discard;
  float far=length(eye-e0);if(far>30.)discard;
  float sa,sb,sc;float a=bound(e0,slots.x,ray,sa),b=bound(e1,slots.y,ray,sb),c=bound(e2,slots.z,ray,sc);
  float two=max(min(a,b),max(min(a,c),min(b,c)));
  float strength=min(two,.80*a+.20*two)*(1.-smoothstep(11.,30.,far));
  // Two fitted roof contours plus a third nearby observation can certify an entire open direction.
  // Use angular clearance in the real masks to bound parallax even at the spherical pole.
  float da=lookup(ray,slots.x).r,db=lookup(ray,slots.y).r,dc=lookup(ray,slots.z).r;
  float core=smoothstep(.65,.84,min(da,min(db,dc)))*(1.-smoothstep(6.,15.,far));
  float measured=max(min(sa,sb),max(min(sa,sc),min(sb,sc)));
  float openCore=core*measured;
  strength=max(strength,openCore);
  float veto=0.;
  if(ray.z<.93){
    for(int k=0;k<9;k++){
      float t=4.*exp2(float(k)*.76);vec3 P=eye+ray*t;
      float u=fixture(normalize(P-e0),slots.x),v=fixture(normalize(P-e1),slots.y),w=fixture(normalize(P-e2),slots.z);
      veto=max(veto,max(min(u,v),max(min(u,w),min(v,w))));
      if(far<1.8)veto=max(veto,u*(1.-core));
    }
  }
  float wa,wb,wc;
  float pa=photoCone(e0,slots.x,ray,wa),pb=photoCone(e1,slots.y,ray,wb),pc=photoCone(e2,slots.z,ray,wc);
  float trueWire=max(min(wa,wb),max(min(wa,wc),min(wb,wc)));
  float closeCamera=1.-smoothstep(1.8,6.5,far);
  float skyPair=max(min(pa,pb),min(pa,pc));
  float certified=max(skyPair,pa*.96*closeCamera*max(.40,max(pb,pc)));
  certified*=1.-max(trueWire,veto);
  certified*=1.-smoothstep(9.,21.,far);
  strength=max(strength*(1.-veto),certified);
  if(foreground>.5 && far<16. && ray.z>.017 && certified<.995){
    vec2 coords=gl_FragCoord.xy/nativeSize;
    vec3 observed=texture2D(nativeFrame,coords).rgb;
    float h0=asin(clamp(ray.z,0.,1.))/1.57079632679;
    vec3 target=mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,h0))/255.;
    if(dot(abs(observed-target),vec3(1./3.))>.012){
      float free=freeRay(ray)*(1.-smoothstep(11.,16.,far));
      certified=max(certified,free);strength=max(strength,certified);
    }
  }
  float originalCertified=certified,contourCoverage=0.;
  float opening=foreground>1.5?photographicOpening(ray):0.;
  float originalOpening=opening;
  if(foreground>1.5 && certified<.996 && ray.z>.04 && ray.z<.999){
    float clearAbove=aboveMeasuredRoofs(ray)*(1.-max(veto,trueWire));
    contourCoverage=clearAbove;opening=max(opening,clearAbove);
  }
  if(foreground>1.5&&ray.z>.04&&ray.z<.9995&&max(opening,certified)<.998){
    float height=asin(clamp(ray.z,0.,1.))/1.57079632679;
    vec3 target=mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,height))/255.;
    vec3 previous=texture2D(nativeFrame,gl_FragCoord.xy/nativeSize).rgb;
    float structural=0.;
    if(dot(abs(previous-target),vec3(1./3.))>.009){
      structural=opticalSky(ray)*(1.-max(veto,trueWire));
      if(structural>.006)structural*=1.-structuralGuard(ray,previous,target);
    }
    contourCoverage=max(contourCoverage,structural);opening=max(opening,structural);
  }
  if(foreground>1.5&&ray.z<.045&&opening<.60)discard;
  certified=max(certified,opening);strength=max(strength,opening);
  if(strength<.002)discard;
  float h=asin(clamp(ray.z,0.,1.))/1.57079632679;
  vec3 sky=mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,h))/255.;
  if(foreground<.5){gl_FragColor=vec4(mix(clearColor,sky,strength),0.);return;}
  float both=min(sa,min(sb,sc));float nearestPair=min(sa,max(sb,sc));float interior=max(both,nearestPair*(.90+.10*min(sb,sc)));
  vec2 uv=gl_FragCoord.xy/nativeSize;vec4 old=texture2D(nativeFrame,uv);
  interior=max(interior,max(openCore,certified));if(interior<.006||dot(abs(old.rgb-sky),vec3(1./3.))<.009)discard;
  vec2 hvec=vec2(2./nativeSize.x,0.),vvec=vec2(0.,2./nativeSize.y);
  vec3 luma=vec3(.2126,.7152,.0722);float l=dot(old.rgb,luma);
  float hmin=min(dot(texture2D(nativeFrame,uv-hvec).rgb,luma),dot(texture2D(nativeFrame,uv+hvec).rgb,luma));
  float vmin=min(dot(texture2D(nativeFrame,uv-vvec).rgb,luma),dot(texture2D(nativeFrame,uv+vvec).rgb,luma));
  float ridge=smoothstep(.075,.24,max(hmin,vmin)-l)*(1.-smoothstep(.05,.14,min(abs(hmin-l),abs(vmin-l))));
  float w=strength*interior*(1.-.92*ridge*(1.-openCore))*mix(1.,.985,old.a);
  if(foreground>1.5){
    float proof=max(originalOpening,max(originalCertified,openCore)*(1.-trueWire));
    if(proof<.91&&contourCoverage<.025)discard;
    gl_FragColor=vec4(sky,max(contourCoverage,smoothstep(.91,.995,proof)));return;
  }
  gl_FragColor=vec4(sky,max(w,certified));
}`;
export async function makeMeasuredSkyBackdrop(adapter){
  const load=await fetch(new URL('dome-observers.json',import.meta.url));
  if(!load.ok)throw Error('无法加载原片天空机位');
  const config=await load.json(),src=await new THREE.TextureLoader().loadAsync(new URL('dome-silhouettes.png',import.meta.url).href);
  let map;try{adapter.check();map=adapter.nativeTexture(src);}finally{src.dispose();}
  map.colorSpace=THREE.NoColorSpace;map.flipY=false;map.generateMipmaps=false;map.minFilter=map.magFilter=THREE.LinearFilter;map.needsUpdate=true;
  const image2=await new THREE.TextureLoader().loadAsync(new URL('fixture-clearances.png',import.meta.url).href);
  let guard;try{adapter.check();guard=adapter.nativeTexture(image2);}finally{image2.dispose();}
  guard.colorSpace=THREE.NoColorSpace;guard.flipY=false;guard.generateMipmaps=false;guard.magFilter=guard.minFilter=THREE.LinearFilter;guard.needsUpdate=true;
  const skyPhotos=await new THREE.TextureLoader().loadAsync(new URL('calibrated-forward-sky.png',import.meta.url).href);
  let forwardMap;try{adapter.check();forwardMap=adapter.nativeTexture(skyPhotos);}finally{skyPhotos.dispose();}
  forwardMap.colorSpace=THREE.NoColorSpace;forwardMap.flipY=false;forwardMap.generateMipmaps=false;forwardMap.minFilter=forwardMap.magFilter=THREE.NearestFilter;forwardMap.needsUpdate=true;
  const poses=await fetch(new URL('registered-fine-poses.json',import.meta.url)).then(response=>response.json());
  const edgeInput=await new THREE.TextureLoader().loadAsync(new URL('roofline-depth.png',import.meta.url).href);
  let edgeTex;try{adapter.check();edgeTex=adapter.nativeTexture(edgeInput);}finally{edgeInput.dispose();}
  edgeTex.colorSpace=THREE.NoColorSpace;edgeTex.flipY=false;edgeTex.generateMipmaps=false;edgeTex.minFilter=edgeTex.magFilter=THREE.NearestFilter;edgeTex.needsUpdate=true;
  const contour=await fetch(new URL('roofline-cameras.json',import.meta.url)).then(response=>response.json());
  const edgeIds=config.centres.map(p=>contour.centers.findIndex(e=>Math.hypot(e[0]-p[0],e[1]-p[1],e[2]-p[2])<.01));
  const taperInput=await new THREE.TextureLoader().loadAsync(new URL('original-contour-confidence.png',import.meta.url).href);
  let taper;try{adapter.check();taper=adapter.nativeTexture(taperInput);}finally{taperInput.dispose();}
  taper.colorSpace=THREE.NoColorSpace;taper.flipY=false;taper.generateMipmaps=false;taper.minFilter=taper.magFilter=THREE.NearestFilter;taper.needsUpdate=true;
  const flowData=await fetch(new URL('./flow-observers.json',import.meta.url)).then(res=>{if(!res.ok)throw Error('Flow camera survey');return res.json()});
  const flowInput=await new THREE.TextureLoader().loadAsync(new URL('./flow-visibility.png',import.meta.url).href);
  let flowMap;try{adapter.check();flowMap=adapter.nativeTexture(flowInput);}finally{flowInput.dispose();}
  flowMap.colorSpace=THREE.NoColorSpace;flowMap.flipY=false;flowMap.generateMipmaps=false;flowMap.minFilter=flowMap.magFilter=THREE.LinearFilter;flowMap.needsUpdate=true;
  const flowSites=flowData.centers.map((p,i)=>({p,i,d:0}));
  const uniforms={flowVisibility:{value:flowMap},flowGrid:{value:flowData.grid},fSlots:{value:[0,1,2,3]},f0:{value:[0,0,0]},f1:{value:[0,0,0]},f2:{value:[0,0,0]},f3:{value:[0,0,0]},contourConfidence:{value:taper},edgeAlternates:{value:[-1,-1]},edgeAtlas:{value:edgeTex},edgeRows:{value:contour.centers.length},edgeSlots:{value:[-1,-1,-1]},forwardVP:{value:new THREE.Matrix4()},forwardEye:{value:new THREE.Vector3()},forwardSky:{value:forwardMap},forwardSlot:{value:0},forwardRows:{value:Math.ceil(poses.length/4)},extra0:{value:[0,0,0]},extra1:{value:[0,0,0]},extraSlots:{value:[0,1]},fixtureMap:{value:guard},nativeFrame:{value:null},nativeSize:{value:new THREE.Vector2(1,1)},foreground:{value:0},skyMap:{value:map},grid:{value:config.grid},eye:{value:[0,0,0]},e0:{value:[0,0,0]},e1:{value:[0,0,0]},e2:{value:[0,0,0]},slots:{value:[0,1,2]},clearColor:{value:new THREE.Color()},pose:{value:new THREE.Matrix4()},invP:{value:new THREE.Matrix4()}};
  const scene=new THREE.Scene(),material=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthWrite:false,depthTest:false,toneMapped:false,blending:THREE.NoBlending});
  const geometry=new THREE.BufferGeometry(),arr=adapter.app.renderer.domElement.ownerDocument.defaultView.Float32Array;
  geometry.setAttribute('position',new THREE.BufferAttribute(new arr([-1,-1,0,3,-1,0,-1,3,0]),3));
  const triangle=new THREE.Mesh(geometry,material);triangle.frustumCulled=false;scene.add(triangle);
  const overlayScene=new THREE.Scene();
  const overlay=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthWrite:false,depthTest:false,transparent:true,toneMapped:false});
  const upper=new THREE.Mesh(geometry,overlay);upper.frustumCulled=false;overlayScene.add(upper);
  const sites=config.centres.map((p,i)=>({p,i,d:0}));let cache=[NaN,NaN,NaN];
  return {scene,overlayScene,composite(frame,size,finalOnly=false){uniforms.nativeFrame.value=frame;uniforms.nativeSize.value.copy(size);uniforms.foreground.value=finalOnly?2.:1.;},update(cam,color){
    uniforms.foreground.value=0.;
    const m=cam.matrixWorld.elements,x=m[12],y=m[13],z=m[14];
    if(x!==cache[0]||y!==cache[1]||z!==cache[2]){
      cache=[x,y,z];
      for(const site of flowSites)site.d=Math.hypot(x-site.p[0],y-site.p[1],z-site.p[2]);
      flowSites.sort((a,b)=>a.d-b.d);
      const l=flowSites.find(s=>s.p[0]<=x)??flowSites[0],rr=flowSites.find(s=>s.p[0]>x&&s!==l)??flowSites.find(s=>s!==l);
      const flowViews=[l,rr,...flowSites.filter(s=>s!==l&&s!==rr).slice(0,2)];
      flowViews.forEach((site,i)=>{uniforms['f'+i].value=site.p;});uniforms.fSlots.value=flowViews.map(s=>s.i);
      let nearest=0,shortest=Infinity;
      for(let j=0;j<poses.length;j++){const e=poses[j].eye,di=(x-e[0])**2+(y-e[1])**2+(z-e[2])**2;if(di<shortest){shortest=di;nearest=j;}}
      uniforms.forwardVP.value.fromArray(poses[nearest].vp);uniforms.forwardEye.value.fromArray(poses[nearest].eye);uniforms.forwardSlot.value=nearest;
      for(const p of sites)p.d=Math.hypot(p.p[0]-x,p.p[1]-y,p.p[2]-z);
      sites.sort((a,b)=>a.d-b.d);uniforms.eye.value=cache;
      const first=sites[0],rest=sites.slice(1),before=rest.find(p=>p.p[0]<=x),after=rest.find(p=>p.p[0]>x);
      const chosen=before&&after&&Math.max(before.d,after.d)<2.2*sites[2].d+1?[first,before,after]:sites.slice(0,3);
      const alternatives=sites.filter(s=>!chosen.includes(s));
      const low=alternatives.find(s=>s.p[0]<x),high=alternatives.find(s=>s!==low&&s.p[0]>=x);
      const eA=low??alternatives[0],eB=high&&high!==eA?high:alternatives.find(s=>s!==eA);
      uniforms.edgeAlternates.value=[edgeIds[eA.i],edgeIds[eB.i]];uniforms.extra0.value=eA.p;uniforms.extra1.value=eB.p;uniforms.extraSlots.value=[eA.i,eB.i];
      for(let i=0;i<3;i++){uniforms['e'+i].value=chosen[i].p;uniforms.slots.value[i]=chosen[i].i;uniforms.edgeSlots.value[i]=edgeIds[chosen[i].i];}
    }
    uniforms.clearColor.value.copy(color);uniforms.pose.value.copy(cam.matrixWorld);uniforms.invP.value.copy(cam.projectionMatrixInverse);
    return sites[0].d<30.;
  },dispose(){flowMap.dispose();taper.dispose();edgeTex.dispose();map.dispose();guard.dispose();forwardMap.dispose();overlay.dispose();material.dispose();geometry.dispose();}};
}

