import * as THREE from 'three';
import {gaussianSurfaceMesh} from './architectural-surfels.mjs';

const slots=6;
const vertex=`attribute float surfaceKind,edgeSupport;varying float kind,range,attested;varying vec2 tc;
void main(){vec4 mv=modelViewMatrix*vec4(position,1.);kind=surfaceKind;attested=edgeSupport;range=-mv.z;tc=uv;gl_Position=projectionMatrix*mv;}`;
const fragment=`uniform sampler2D photo;varying float kind,range,attested;varying vec2 tc;
layout(location=0) out vec4 image;layout(location=1) out vec4 geometry;
void main(){
  vec4 col=texture(photo,tc);
  if((kind<1.5&&col.a<.76)||(kind>1.5&&(col.a<.32||col.a>.70)))discard;
  float d=clamp(floor(range*32.+.5),1.,65535.);
  float category=kind<1.5&&attested>.94?113./255.:kind/3.;
  image=vec4(col.rgb,1.);geometry=vec4(floor(d/256.)/255.,mod(d,256.)/255.,category,1.);
}`;

function observedMesh(adapter,view,spec,buffer,texture,faces,support){
  const realm=adapter.realm,{width:w,height:h}=spec,n=w*h,raw=new Uint16Array(buffer);
  if(raw.length!==n)throw Error('Incomplete rectified depth '+view.key);
  if(faces&&faces.length!==(w-1)*(h-1))throw Error('Incomplete facade connectivity '+view.key);
  if(support&&support.length!==Math.ceil(n/8))throw Error('Incomplete facade evidence '+view.key);
  const pos=new realm.Float32Array(n*3),uv=new realm.Float32Array(n*2),kind=new realm.Uint8Array(n);
  const depth=new Float32Array(n),index=new realm.Uint32Array((w-1)*(h-1)*6);
  const {focal,cx,cy,sampleStep,sampleOffset}=spec.calibration;
  for(let i=0;i<n;i++){
    const d=(raw[i]&32767)/spec.depthUnitsPerMetre,x=i%w,y=Math.floor(i/w);
    depth[i]=d;kind[i]=d?1+(raw[i]>>15):0;
    pos[i*3]=view.eye[0]+d*(x*sampleStep+sampleOffset-cx)/focal;
    pos[i*3+1]=view.eye[1]+view.side*d;
    pos[i*3+2]=view.eye[2]+d*(cy-y*sampleStep-sampleOffset)/focal;
    uv[i*2]=(x+.5)/w;uv[i*2+1]=(y+.5)/h;
  }
  let offset=0;
  function triangle(a,b,c,supported){
    if(!kind[a]||kind[a]!==kind[b]||kind[a]!==kind[c])return;
    if(spec.explicitConnectivity&&!supported)return;
    const near=Math.min(depth[a],depth[b],depth[c]);
    if(!supported&&Math.max(depth[a],depth[b],depth[c])-near>=.38+.028*near)return;
    index[offset++]=a;index[offset++]=b;index[offset++]=c;
  }
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const a=y*w+x,flags=faces?.[y*(w-1)+x]??0;
    triangle(a,a+1,a+w,flags&1);triangle(a+1,a+w+1,a+w,flags&2);
  }
  const geo=new THREE.BufferGeometry();
  if(support){
    const flags=new realm.Uint8Array(n);
    for(let i=0;i<n;i++)flags[i]=(support[i>>3]>>(i&7))&1;
    geo.setAttribute('edgeSupport',new THREE.BufferAttribute(flags,1));
  }
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  geo.setAttribute('surfaceKind',new THREE.BufferAttribute(kind,1));geo.setIndex(new THREE.BufferAttribute(index.slice(0,offset),1));
  const mat=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,fragmentShader:fragment,
    uniforms:{photo:{value:texture}},side:THREE.DoubleSide,toneMapped:false});
  mat.defaultAttributeValues.edgeSupport=[0];
  return new THREE.Mesh(geo,mat);
}

const seq=Array.from({length:slots},(_,i)=>i);
const composite=`uniform vec2 viewport,proj;uniform int used;uniform bool gaussian,validatedDistant,certifiedContours;
uniform sampler2D furniture,car;
uniform sampler2D skyBits;uniform ivec3 skyGrid;
uniform vec3 worldEye;uniform mat3 cameraBasis;uniform vec4 surveyEyes[5];uniform vec2 elevations;
${seq.map(i=>'uniform sampler2D image'+i+',geo'+i+';').join('\n')}
uniform float alignment[${slots}],detailGain;out vec4 result;
vec4 surface(int n,vec2 st){${seq.map(i=>'if(n=='+i+')return texture(geo'+i+',st);').join('')}return vec4(0.);}
vec4 sourceColor(int n,vec2 st){${seq.map(i=>'if(n=='+i+')return texture(image'+i+',st);').join('')}return vec4(0.);}
float depth(vec4 g){return 8.*(g.r*255.+g.g*(255./256.));}
ivec2 skyVotes(vec3 point){
  ivec2 result=ivec2(0);
  for(int i=0;i<5;i++){
    vec3 v=point-surveyEyes[i].xyz;
    float lon=atan(v.x,v.y),el=degrees(atan(v.z,length(v.xy)));
    if(el<=elevations.y||el>=elevations.x)continue;
    int x=int(fract(lon/6.28318530718+.5)*float(skyGrid.x));
    int y=int((elevations.x-el)/(elevations.x-elevations.y)*float(skyGrid.y));
    int id=int(surveyEyes[i].w),stride=skyGrid.x/8;
    ivec2 p=ivec2((id%skyGrid.z)*stride+x/8,(id/skyGrid.z)*skyGrid.y+y);
    uvec2 bits=uvec2(round(texelFetch(skyBits,p,0).rg*255.));
    result+=ivec2((bits>>uint(x%8))&uvec2(1u));
  }
  return result;
}
void main(){
  vec2 uv=gl_FragCoord.xy/viewport;vec4 g[${slots}],col[${slots}];float d[${slots}];bool good[${slots}];
  ${seq.map(i=>'g['+i+']=texture(geo'+i+',uv);col['+i+']=texture(image'+i+',uv);').join('\n')}
  for(int i=0;i<${slots};i++){
    d[i]=depth(g[i]);good[i]=i<used&&g[i].a>.9&&g[i].b<.52&&d[i]>.4&&(!gaussian||col[i].a>.12);
    if(gaussian)col[i].rgb/=max(.001,col[i].a);
  }
  int winner=-1;float high=-1.;
  for(int i=0;i<${slots};i++){
    if(!good[i])continue;int votes=0,blocked=0;float score=0.;
    for(int j=0;j<${slots};j++){
      if(j>=used)break;
      if(g[j].a>.9&&g[j].b>.52&&d[j]<d[i]+.13+.008*d[i])blocked++;
      float tolerance=validatedDistant&&d[i]>50.?(.48+.070*d[i]):(.48+.034*d[i]);
      if(good[j]&&abs(d[j]-d[i])<tolerance){
        votes++;score+=1.+.23*alignment[j]+.18*(1.-smoothstep(.075,.22,length(col[j].rgb-col[i].rgb)));
      }
    }
    if(blocked>0)continue;
    if(votes==1){
      vec2 unit=2./vec2(textureSize(geo0,0));
      vec2 stepUV[4]=vec2[4](vec2(unit.x,0.),vec2(-unit.x,0.),vec2(0.,unit.y),vec2(0.,-unit.y));
      int adjacent=0;
      bool distant=validatedDistant&&d[i]>50.;
      for(int k=0;k<4;k++){vec4 a=surface(i,uv+stepUV[k]);if(a.a>.9&&a.b<.52&&abs(depth(a)-d[i])<.34+(distant?.10:.029)*d[i])adjacent++;}
      if(adjacent<(distant?2:4))continue;
    }
    score+=.62*alignment[i];
    if(score>high){high=score;winner=i;}
  }
  vec3 ray=cameraBasis*vec3((uv*2.-1.)/proj,-1.);
  if(winner<0&&certifiedContours){
    for(int i=0;i<${slots};i++){
      if(!good[i]||g[i].b<.40||alignment[i]<=high)continue;
      bool blocked=false;
      for(int j=0;j<${slots};j++)if(j<used&&g[j].a>.9&&g[j].b>.52&&d[j]<d[i]+.13+.008*d[i])blocked=true;
      if(!blocked){winner=i;high=alignment[i];}
    }
  }
  if(winner>=0&&skyGrid.x>0){ivec2 votes=skyVotes(worldEye+ray*d[winner]);if(votes.x>=2||votes.y>=3)winner=-1;}
  if(winner<0){
    if(skyGrid.x==0||ray.z<=.07||texture(furniture,uv).a>.4||texture(car,uv).a>.4)discard;
    for(int i=0;i<${slots};i++){if(i<used&&g[i].a>.9&&g[i].b>.52)discard;}
    vec3 direction=normalize(ray);
    if(skyVotes(worldEye+direction*1800.).x!=5||skyVotes(worldEye+direction*12.).x!=5||
       skyVotes(worldEye+direction*32.).x!=5||skyVotes(worldEye+direction*85.).x!=5||
       skyVotes(worldEye+direction*250.).x!=5)discard;
    float elevation=asin(clamp(direction.z,0.,1.))/1.57079632679;
    result=vec4(mix(vec3(239.,246.,251.),vec3(119.,183.,230.),smoothstep(0.,1.,elevation))/255.,1.);
    return;
  }
  float axial=d[winner];float radial=axial*length(vec3((uv*2.-1.)/proj,1.));
  vec4 fg=texture(furniture,uv);
  if((fg.a>.4&&exp2(fg.r*12.)-1.<radial+.25)||texture(car,uv).a>.4)discard;
  vec3 observed=col[winner].rgb;
  if(detailGain>0.){
    vec3 correction=vec3(0.);float support=1.25;
    for(int i=0;i<${slots};i++){
      if(!good[i]||abs(d[i]-axial)>=.42+.027*axial)continue;
      vec3 delta=col[i].rgb-observed;
      float weight=max(0.,1.-length(delta)*(255./55.));
      weight=weight*weight*alignment[i];correction+=weight*delta;support+=weight;
    }
    vec2 texel=1./vec2(textureSize(geo0,0));
    const vec2 offsets[4]=vec2[4](vec2(1.,0.),vec2(-1.,0.),vec2(0.,1.),vec2(0.,-1.));
    const vec3 luminance=vec3(.299,.587,.114);
    float total=0.,weight=0.;
    for(int radius=1;radius<=2;radius++)for(int j=0;j<4;j++){
      vec2 st=uv+offsets[j]*float(radius)*texel;
      if(any(lessThan(st,vec2(0.)))||any(greaterThanEqual(st,vec2(1.))))continue;
      vec4 neighbor=surface(winner,st);
      if(neighbor.a<.9||neighbor.b>=.52||abs(depth(neighbor)-axial)>=.40+.046*axial)continue;
      vec4 c=sourceColor(winner,st);if(gaussian&&c.a<=.12)continue;
      float w=radius==1?1.:.55;
      total+=dot(c.rgb/(gaussian?c.a:1.),luminance)*w;weight+=w;
    }
    float detail=weight>=3.4?clamp(dot(observed,luminance)-total/weight,-13./255.,13./255.):0.;
    observed=clamp(observed+correction/support+detailGain*detail,0.,1.);
  }
  result=vec4(observed,1.);
}`;

function disposeMesh(obj){
  obj.geometry.dispose();
  const bank=obj.userData.archGaussian;
  if(bank){bank.depth.dispose();bank.color.dispose();}
  else{obj.material.uniforms.photo.value.dispose();obj.material.dispose();}
}

export async function installObservedFrontages(adapter,descriptor,gaussian){
  const root=new URL(descriptor.url,location.origin),rsp=await fetch(new URL('index.json',root));
  if(!rsp.ok)throw Error('Missing calibrated frontage index');
  const spec=await rsp.json(),{app,realm}=adapter,r=app.renderer,stations=new Map(),cache=new Map();
  const sky=spec.skyline;
  let skyTexture=null;
  if(sky){
    const res=await fetch(new URL(sky.file,root));
    if(!res.ok)throw Error('Missing source skyline');
    const bytes=new realm.Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const width=sky.width/8*sky.columns,height=sky.height*Math.ceil(sky.cameras.length/sky.columns);
    if(bytes.length!==width*height*2)throw Error('Incomplete source skyline');
    skyTexture=new THREE.DataTexture(bytes,width,height,THREE.RGFormat);
    skyTexture.minFilter=skyTexture.magFilter=THREE.NearestFilter;skyTexture.needsUpdate=true;
  }
  for(const v of spec.views){if(!stations.has(v.station))stations.set(v.station,[]);stations.get(v.station).push(v);}
  const loader=new THREE.TextureLoader(),screen=new THREE.Scene(),lens=new THREE.Camera(),dir=new THREE.Vector3();
  const uniforms={viewport:{value:new THREE.Vector2()},proj:{value:new THREE.Vector2()},used:{value:0},gaussian:{value:gaussian},
    validatedDistant:{value:spec.validatedDistant===true},
    certifiedContours:{value:descriptor.certifiedContours===true},
    detailGain:{value:descriptor.detailGain??0},
    skyBits:{value:skyTexture},skyGrid:{value:new THREE.Vector3(sky?.width??0,sky?.height??0,sky?.columns??1)},
    elevations:{value:new THREE.Vector2(sky?.top??84,sky?.bottom??-48)},worldEye:{value:new THREE.Vector3()},cameraBasis:{value:new THREE.Matrix3()},
    surveyEyes:{value:Array.from({length:5},()=>new THREE.Vector4())},
    alignment:{value:new Float32Array(slots)},car:{value:null},furniture:{value:null}};
  for(const i of seq){uniforms['image'+i]={value:null};uniforms['geo'+i]={value:null};}
  const mat=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:composite,uniforms,depthTest:false,depthWrite:false,toneMapped:false});
  const tri=new THREE.BufferGeometry();tri.setAttribute('position',new THREE.BufferAttribute(new realm.Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  screen.add(new THREE.Mesh(tri,mat));
  const carScene=new THREE.Scene(),carParts=new Map(),silhouette=new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide});
  let lastSelection='',selected=[],wanted=new Set(),active=false,dead=false,error=null,task=null,revision=0,frameKey='',targets=[],sum=[],carTarget=null,w=0,h=0;
  function select(cam){
    cam.getWorldDirection(dir);
    const selectionKey=[Math.round(cam.position.x*5),Math.round(cam.position.z*5),Math.round(dir.x*65),Math.round(dir.y*65),
      Math.round(cam.fov*4),Math.round(cam.aspect*40)].join('/');
    if(selectionKey===lastSelection)return;
    lastSelection=selectionKey;
    if(sky){
      const chosen=[];
      const order=sky.cameras.map((_,i)=>i).sort((a,b)=>Math.abs(sky.cameras[a].eye[0]-cam.position.x)-Math.abs(sky.cameras[b].eye[0]-cam.position.x));
      for(const id of order){
        const eye=sky.cameras[id].eye;
        if(chosen.some(x=>Math.abs(x-eye[0])<=1.75))continue;
        uniforms.surveyEyes.value[chosen.length].set(...eye,id);chosen.push(eye[0]);
        if(chosen.length===5)break;
      }
    }
    const closest=[...stations.keys()].sort((a,b)=>Math.abs(stations.get(a)[0].eye[0]-cam.position.x)-Math.abs(stations.get(b)[0].eye[0]-cam.position.x));
    const closestEye=stations.get(closest[0])[0].eye;
    active=Math.abs(cam.position.z-closestEye[2])>1.85;
    const look=THREE.MathUtils.clamp(dir.x*18/Math.max(.52,Math.abs(dir.y)),-22,22),center=cam.position.x+look*.62;
    const side=Math.abs(dir.y)>Math.sin(Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov*.5))*cam.aspect))+.08?Math.sign(dir.y):0;
    selected=[];wanted=new Set();const already=new Set();
    const direction=look>=0?1:-1;
    if(active)for(const [rank,x] of [cam.position.x,center+.48*look,center-direction*8,center+direction*8,center-direction*14,center+direction*15,center].entries()){
      const id=closest.filter(i=>!already.has(i)).sort((a,b)=>Math.abs(stations.get(a)[0].eye[0]-x)-Math.abs(stations.get(b)[0].eye[0]-x))[0];
      if(id===undefined||Math.abs(stations.get(id)[0].eye[0]-center)>49)continue;
      already.add(id);if(rank===2)continue;const views=stations.get(id).filter(v=>!side||v.side===side);
      selected.push(views);for(const v of views)wanted.add(v.key);
    }
    for(const [key,mesh] of cache)if(!wanted.has(key)){mesh.removeFromParent();disposeMesh(mesh);cache.delete(key);revision++;}
  }
  function assetUrl(v,ext){
    const base=v.inherited?new URL(v.inheritedRoot??spec.inheritedRoot,root):root;
    return new URL(v.key+ext,base);
  }
  async function data(v,ext){const res=await fetch(assetUrl(v,ext));if(!res.ok)throw Error('Missing observation '+v.key+ext);return res.arrayBuffer();}
  async function populate(){
    while(!dead){
      const view=selected.flat().find(v=>!cache.has(v.key));if(!view)break;
      let mesh;
      if(gaussian)mesh=gaussianSurfaceMesh(adapter,view,await data(view,'.gsb'),8);
      else{
        const [depth,faces,support]=await Promise.all([data(view,'.bin'),view.facesSha256?data(view,'.faces'):null,view.supportHash?data(view,'.cert'):null]);
        const photo=await loader.loadAsync(assetUrl(view,'.webp').href);photo.flipY=false;
        photo.colorSpace=THREE.NoColorSpace;photo.anisotropy=Math.min(4,r.capabilities.getMaxAnisotropy());photo.needsUpdate=true;
        mesh=observedMesh(adapter,view,spec,depth,photo,faces&&new Uint8Array(faces),support&&new Uint8Array(support));
      }
      if(dead||!wanted.has(view.key)){disposeMesh(mesh);continue;}
      cache.set(view.key,mesh);revision++;
    }
  }
  function start(){if(!dead&&!error&&!task&&selected.flat().some(v=>!cache.has(v.key)))task=populate().catch(e=>{error=String(e);console.error(e);}).finally(()=>{task=null;});}
  async function prepare(cam){select(cam);start();await task;if(error)throw Error(error);}
  function disposeTargets(){for(const t of [...targets,...sum])t.dispose();carTarget?.dispose();}
  function resize(size){
    const scale=Math.min(1,1440/Math.max(size.x,size.y)),nw=Math.round(size.x*scale),nh=Math.round(size.y*scale);
    if(w===nw&&h===nh)return;
    w=nw;h=nh;disposeTargets();const options={stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter};
    targets=seq.map(()=>new THREE.WebGLRenderTarget(w,h,{...options,count:2}));
    sum=gaussian?seq.map(()=>new THREE.WebGLRenderTarget(w,h,{...options,type:THREE.HalfFloatType,depthBuffer:false})):[];
    carTarget=new THREE.WebGLRenderTarget(w,h,{...options,depthBuffer:false});frameKey='';
  }
  const scenes=seq.map(()=>new THREE.Scene());
  function draw(original,cam,mask,size){
    select(cam);start();
    const groups=selected.filter(views=>views.every(v=>cache.has(v.key)));if(!active||groups.length<2)return;
    resize(size);
    const key=[revision,...groups.map(v=>v.map(a=>a.key).join(',')),...cam.matrixWorld.elements,...cam.projectionMatrix.elements].join('/');
    if(key!==frameKey){
      for(let i=0;i<groups.length;i++){
        const scene=scenes[i];scene.clear();
        for(const v of groups[i]){const mesh=cache.get(v.key);scene.add(mesh);if(gaussian){const g=mesh.userData.archGaussian;g.uniforms.viewport.value.set(w,h);mesh.material=g.depth;}}
        r.setRenderTarget(targets[i]);r.setClearColor(0,0);r.clear(true,true,false);original.call(r,scene,cam);
        if(gaussian){
          for(const mesh of scene.children){const g=mesh.userData.archGaussian;mesh.material=g.color;g.uniforms.depthMap.value=targets[i].textures[1];}
          r.setRenderTarget(sum[i]);r.clear(true,false,false);original.call(r,scene,cam);
        }
      }
      frameKey=key;
    }
    r.setRenderTarget(carTarget);r.setClearColor(0,0);r.clear(true,false,false);
    if(app.showCar&&app.car?.root?.visible){
      for(const mirror of carParts.values())mirror.visible=false;
      app.car.root.traverseVisible(source=>{
        if(!source.isMesh)return;
        let mirror=carParts.get(source);if(!mirror){mirror=new THREE.Mesh(source.geometry,silhouette);mirror.matrixAutoUpdate=false;carScene.add(mirror);carParts.set(source,mirror);}
        mirror.visible=true;mirror.matrix.copy(source.matrixWorld);mirror.matrixWorldNeedsUpdate=true;
      });
      original.call(r,carScene,cam);
    }
    r.setRenderTarget(null);
    for(const i of seq){
      const j=Math.min(i,groups.length-1),delta=groups[j][0].eye[0]-cam.position.x;
      uniforms.alignment.value[i]=1/(1+.004*delta*delta);
      uniforms['image'+i].value=gaussian?sum[j].texture:targets[j].textures[0];uniforms['geo'+i].value=targets[j].textures[1];
    }
    uniforms.used.value=groups.length;uniforms.furniture.value=mask;uniforms.car.value=carTarget.texture;
    uniforms.viewport.value.copy(size);const p=cam.projectionMatrix.elements;uniforms.proj.value.set(p[0],p[5]);
    uniforms.worldEye.value.copy(cam.position);uniforms.cameraBasis.value.setFromMatrix4(cam.matrixWorld);
    original.call(r,screen,lens);
  }
  function dispose(){dead=true;for(const mesh of cache.values())disposeMesh(mesh);cache.clear();disposeTargets();skyTexture?.dispose();tri.dispose();mat.dispose();silhouette.dispose();carParts.clear();}
  return {prepare,draw,dispose,snapshot:()=>({active,loaded:cache.size,stations:selected.map(v=>v[0].station),error,representation:gaussian?'oriented-gaussians':'textured-surfaces'})};
}
