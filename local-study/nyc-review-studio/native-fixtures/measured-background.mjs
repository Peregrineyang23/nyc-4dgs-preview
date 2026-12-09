import {installArchitecturalPhotos} from './architectural-photos.mjs';
import {gradeSkyGroup,gradeSkySource,fadeOpaqueFixture,fixtureShader} from './chase-visibility.mjs';
import {installOpeningFixtures} from './high-signal.mjs';
import {installTeslaContact} from '/nyc-4dgs-preview/local-study/nyc-review-studio/tesla-contact.mjs';
import {hoodSurface} from '../native-hood/hood-surface.mjs';
import {makeMeasuredSkyBackdrop} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-horizon-background.mjs';
import * as THREE from 'three';

export async function installMeasuredBackground(adapter,entryId){
  const app=adapter.app,r=app.renderer,group=adapter.entries.get(entryId).group;
  const measuredSignal=await installOpeningFixtures(adapter);
  const wallLayer=adapter.entries.get('measured-facade-shell');
  const wallViews=wallLayer?await installArchitecturalPhotos(adapter,new URL('./architectural-shell-scene/architecture/views/',import.meta.url).href):null;
  adapter.architecturalPhotos=wallViews;
  const groups=[group,adapter.entries.get('corroborated-street-geometry').group];
  const model=new THREE.Scene(),composite=new THREE.Scene(),screenCamera=new THREE.Camera();
  const size=new THREE.Vector2(),lastSize=new THREE.Vector2(),savedColor=new THREE.Color(),displayClear=new THREE.Color();
  const pairs=[];let target,frame;
  const photoVertex=`attribute vec2 surveyEvidence;
    varying vec2 tc;varying vec2 provenance;varying vec3 worldPoint;varying float viewDepth;
    void main(){tc=uv;provenance=surveyEvidence;vec4 w=modelMatrix*vec4(position,1.);
      vec4 mv=viewMatrix*w;worldPoint=w.xyz;viewDepth=-mv.z;gl_Position=projectionMatrix*mv;}`;
  const photoFragment=`uniform sampler2D photograph;
    varying vec2 tc;varying vec2 provenance;varying vec3 worldPoint;varying float viewDepth;
    layout(location=0) out vec4 image;layout(location=1) out vec4 geometry;
    vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
    void main(){float weight=1.;if(provenance.x>.01){
      float area=length(cross(dFdx(worldPoint),dFdy(worldPoint)));
      float limit=provenance.y<2.5?.14:.05;
      weight=provenance.x*smoothstep(limit,5.*limit,area);
    }if(weight<.015)discard;
    vec3 color=encode(texture(photograph,tc).rgb);image=vec4(color*weight,weight);
    float code=clamp(floor(log2(max(1.,viewDepth))*65535./14.+.5),0.,65535.);
    geometry=vec4(floor(code/256.)/255.,mod(code,256.)/255.,provenance.y/4.,1.);
    }`;
  groups.forEach((parent,index)=>parent.traverse(source=>{if(!source.isMesh || !source.material.map)return;
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:photoVertex,fragmentShader:photoFragment,uniforms:{photograph:{value:source.material.map}},side:THREE.DoubleSide,toneMapped:false});
    source.geometry.setAttribute('surveyEvidence',source.geometry.getAttribute('uv1'));
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;model.add(mesh);pairs.push({source,mesh,index});
  }));

  const street=adapter.entries.get('intersection-static-photographs').group;
  const intersectionScene=new THREE.Scene(),intersectionCopies=[];
  street.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('photographicSupport',source.geometry.getAttribute('uv1'));
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{baseFrame:{value:null},photo:{value:source.material.map}},
      vertexShader:`attribute vec2 photographicSupport;varying vec2 support,tc;varying vec3 worldPoint;
        void main(){support=photographicSupport;tc=uv;vec4 w=modelMatrix*vec4(position,1.);worldPoint=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader:`uniform sampler2D baseFrame,photo;varying vec2 support,tc;varying vec3 worldPoint;out vec4 result;
        vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(vec3(0.),v),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
        float luma(vec3 v){return dot(v,vec3(.2126,.7152,.0722));}
        void main(){ivec2 p=ivec2(gl_FragCoord.xy),sz=textureSize(baseFrame,0);vec3 original=texelFetch(baseFrame,p,0).rgb;
          vec3 target=encode(texture(photo,tc).rgb);vec3 direction=normalize(worldPoint-cameraPosition);
          float off=length(direction-normalize(worldPoint-vec3(172.333955,-.225796,4.906960)));
          float weight=support.x*(1.-smoothstep(.11,.34,off));if(weight<.01)discard;
          float t=clamp(asin(clamp(direction.z,0.,1.))/1.5707963,0.,1.);vec3 blue=(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'}+smoothstep(0.,1.,t)*vec3(-31.,-22.,-8.))/255.;
          if(direction.z>0.&&distance(original,blue)<.025)discard;
          float src=luma(original),dst=luma(target),delta=dst-src;
          float x1=luma(texelFetch(baseFrame,clamp(p+ivec2(2,0),ivec2(0),sz-1),0).rgb);
          float x2=luma(texelFetch(baseFrame,clamp(p-ivec2(2,0),ivec2(0),sz-1),0).rgb);
          float y1=luma(texelFetch(baseFrame,clamp(p+ivec2(0,2),ivec2(0),sz-1),0).rgb);
          float y2=luma(texelFetch(baseFrame,clamp(p-ivec2(0,2),ivec2(0),sz-1),0).rgb);
          float ridge=smoothstep(.075,.23,max(min(x1,x2),min(y1,y2))-src);
          float positive=mix(.69,1.,smoothstep(.02,.12,delta))*(1.-.68*ridge);
          float negative=.80*smoothstep(.23,.46,src)*smoothstep(.22,.41,dst);
          weight*=mix(negative,positive,smoothstep(-.009,.016,delta));
          weight*=1.-smoothstep(.22,.83,support.y);
          if(weight<.004)discard;result=vec4(mix(original,target,weight),1.);}`,
      toneMapped:false,depthTest:true,depthWrite:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;intersectionScene.add(mesh);intersectionCopies.push({source,mesh});
  });
  const wideGroup=adapter.entries.get('wide-terminal-survey').group,wideScene=new THREE.Scene(),wideCopies=[];
  wideGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('wideEvidence',source.geometry.getAttribute('uv1'));
    const mat=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{photo:{value:source.material.map},base:{value:null},recoverShadow:{value:0}},
      vertexShader:`attribute vec2 wideEvidence;varying vec2 ev,tc;varying vec3 pos;
        void main(){vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;ev=wideEvidence;tc=uv;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader:`uniform sampler2D photo,base;uniform float recoverShadow;varying vec2 ev,tc;varying vec3 pos;out vec4 result;
        vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
        void main(){vec3 ref=vec3(172.333955,-.225796,4.90696);vec3 ray=normalize(pos-cameraPosition);
          float angle=distance(ray,normalize(pos-ref)),local=1.-smoothstep(10.,44.,distance(ref,cameraPosition));
          float w=ev.x*local*(1.-smoothstep(.035,.18,angle));if(w<.004)discard;
          vec3 old=texelFetch(base,ivec2(gl_FragCoord.xy),0).rgb,col=encode(texture(photo,tc).rgb);
          float h=asin(clamp(ray.z,0.,1.))/1.5707963;vec3 sky=mix(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'},${adapter.chaseVisibility?gradeSkySource('vec3(109.,163.,210.)'):'vec3(109.,163.,210.)'},smoothstep(0.,1.,h))/255.;
          if((ev.y<10.||ev.y>15.)&&ray.z>.005&&distance(old,sky)<.03)discard;
          // A recorded edge-on pole or signal remains in front of a more distant facade.
          if(ev.y<10.){ivec2 p=ivec2(gl_FragCoord.xy),sz=textureSize(base,0)-1;vec3 lum=vec3(.2126,.7152,.0722);
            float l=dot(old,lum);float a=min(dot(texelFetch(base,clamp(p+ivec2(2,0),ivec2(0),sz),0).rgb,lum),dot(texelFetch(base,clamp(p-ivec2(2,0),ivec2(0),sz),0).rgb,lum));
            float b=min(dot(texelFetch(base,clamp(p+ivec2(0,2),ivec2(0),sz),0).rgb,lum),dot(texelFetch(base,clamp(p-ivec2(0,2),ivec2(0),sz),0).rgb,lum));
            w*=1.-.70*smoothstep(.10,.24,max(a,b)-l)*(1.-smoothstep(.04,.12,min(abs(a-l),abs(b-l))));}
          // In street shadows, allow a darker replacement only when the photographs still carry
          // enough light to distinguish the surface from the black transmittance artifacts.
          float oldLight=dot(old,vec3(.2126,.7152,.0722)),newLight=dot(col,vec3(.2126,.7152,.0722));
          if(ev.y<10.||ev.y>15.){
            float confirmed=smoothstep(.275,.50,max(col.r,max(col.g,col.b)));
            float darker=smoothstep(.0,.07,oldLight-newLight);
            w*=1.-darker*(1.-confirmed);
            if(ev.y<10.&&ev.y>1.)w*=.55;
          }
          bool lower=ev.y<10.||ev.y>15.;
          float peak=max(col.r,max(col.g,col.b));
          bool preserve=(peak<.29)||(lower&&ev.y<15.&&(peak<.45||max(old.r,max(old.g,old.b))<.40||newLight<oldLight-.055));
          if(recoverShadow>.5){
            if(!preserve)discard;
            result=vec4(mix(min(old,col),col,w),1.);
          }else{
            if(preserve)discard;
            result=vec4(col,w);
          }}`,transparent:true,toneMapped:false,depthTest:true,depthWrite:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(source.geometry,mat);mesh.matrixAutoUpdate=false;wideScene.add(mesh);wideCopies.push({source,mesh});
    // Keep the existing radiance floor in shadows while allowing verified later views to reveal detail.
    const recovery=mat.clone();recovery.uniforms.photo.value=source.material.map;
    recovery.uniforms.recoverShadow.value=1.;recovery.blending=THREE.CustomBlending;
    recovery.blendEquation=THREE.MaxEquation;recovery.blendSrc=THREE.OneFactor;recovery.blendDst=THREE.OneFactor;
    const lit=new THREE.Mesh(source.geometry,recovery);lit.matrixAutoUpdate=false;lit.renderOrder=1;
    wideScene.add(lit);wideCopies.push({source,mesh:lit});
  });
  const uniforms={inputFrame:{value:null},photos:{value:null},shapes:{value:null},frameSize:{value:size},clipParams:{value:new THREE.Vector2()}};
  const pass=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms,depthTest:true,depthWrite:false,toneMapped:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`uniform sampler2D inputFrame,photos,shapes;uniform vec2 frameSize,clipParams;
    out vec4 result;
    float depthOf(vec4 m){vec2 p=m.rg/max(.001,m.a);return (p.r*65280.+p.g*255.)*14./65535.;}
    float cat(vec4 m){return floor(4.*m.b/max(.001,m.a)+.5);}
    void main(){
      ivec2 sz=ivec2(frameSize),p=ivec2(gl_FragCoord.xy);vec4 raw=texelFetch(inputFrame,p,0);
      float gap=1.-raw.a;if(gap<=.18)discard;
      vec4 direct=texelFetch(photos,p,0),dm=texelFetch(shapes,p,0);
      vec4 seed=dm,seedColor=direct;float best=direct.a> .12?2.+direct.a:0.;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        ivec2 q=clamp(p+ivec2(x,y),ivec2(0),sz-1);
        vec4 b=texelFetch(photos,q,0);float score=b.a/(1.+float(x*x+y*y));
        if(score>best){best=score;seed=texelFetch(shapes,q,0);seedColor=b;}
      }
      if(best<.055 || seed.a<.05)discard;
      float group=cat(seed),z=depthOf(seed);vec3 reference=seedColor.rgb/max(.015,seedColor.a);
      vec3 sum=vec3(0.);float w=0.,zsum=0.,space=0.,left=0.,right=0.,up=0.,down=0.;
      for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
        ivec2 q=clamp(p+ivec2(x,y),ivec2(0),sz-1);vec4 b=texelFetch(photos,q,0);
        float kernel=exp(-.42*float(x*x+y*y));space+=kernel;
        if(b.a<.035)continue;vec4 m=texelFetch(shapes,q,0);float dz=depthOf(m)-z;
        if(cat(m)!=group || abs(dz)>(group<2.5?.36:.13))continue;
        vec3 color=b.rgb/max(.015,b.a);float residual=length(color-reference);
        float wc=kernel*b.a*(1.-smoothstep(.09,.30,residual));sum+=wc*color;w+=wc;zsum+=wc*dz;
        if(x<0)left+=wc;if(x>0)right+=wc;if(y<0)up+=wc;if(y>0)down+=wc;
      }
      if(w<.06)discard;
      float density=w/space;
      float surround=smoothstep(.06,.49,min(left,right))*smoothstep(.06,.49,min(up,down));
      float middle=direct.a;float support=max(middle*(.38+.62*smoothstep(.04,.64,density)),
        surround*smoothstep(.12,.70,density)*.88);
      if(middle<.03 && gap<.68)discard;
      vec3 target=sum/w;
      if(middle>.03){float preserve=smoothstep(.12,.93,middle)*(.66+.34*smoothstep(.28,.84,density));target=mix(target,direct.rgb/max(.015,middle),preserve);}
      float delta=dot(target-raw.rgb,vec3(.2126,.7152,.0722));
      float strength=support*smoothstep(.18,.82,gap)*smoothstep(.016,.094,delta);
      if(strength<.003)discard;
      float depth=exp2(z+(middle>.2?0.:zsum/w));
      gl_FragDepth=clamp(.5*(-clipParams.x+clipParams.y/depth)+.5,0.,1.);
      result=vec4(mix(raw.rgb,target,strength),1.);
    }`});
  const triangle=new THREE.BufferGeometry();
  triangle.setAttribute('position',new THREE.BufferAttribute(new r.domElement.ownerDocument.defaultView.Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  const screen=new THREE.Mesh(triangle,pass);screen.frustumCulled=false;composite.add(screen);
  const backdrop=await makeMeasuredSkyBackdrop(adapter);
  if(adapter.chaseVisibility){gradeSkyGroup(backdrop.scene);gradeSkyGroup(backdrop.overlayScene);}
  const fixtureGroup=adapter.entries.get('static-street-instances').group;
  const fixtureScene=new THREE.Scene(),fixtureCopies=[];
  const image=await new THREE.TextureLoader().loadAsync(new URL('fixture-visibility.png',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href).href);
  let visibilityMap;try{adapter.check();visibilityMap=adapter.nativeTexture(image);}finally{image.dispose();}
  visibilityMap.flipY=false;visibilityMap.colorSpace=THREE.NoColorSpace;visibilityMap.generateMipmaps=false;
  visibilityMap.magFilter=visibilityMap.minFilter=THREE.LinearFilter;visibilityMap.needsUpdate=true;
  fixtureGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('instanceSurvey',source.geometry.getAttribute('uv1'));
    // Apply measured exposure visibility to the opaque material used by mesh-only and reflection passes.
    const prior=source.material.onBeforeCompile.bind(source.material);
    source.material.onBeforeCompile=program=>{
      prior(program);if(adapter.chaseVisibility)fadeOpaqueFixture(program);program.uniforms.retiredHead=measuredSignal.retiredHead;program.uniforms.fixtureExposure={value:visibilityMap};
      program.vertexShader='uniform vec3 retiredHead;attribute vec2 instanceSurvey;uniform sampler2D fixtureExposure;varying float photoVisibility;\n'+program.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n photoVisibility=texture2D(fixtureExposure,vec2(clamp((cameraPosition.x+100.5)/1001.,0.,1.),instanceSurvey.x)).r*((instanceSurvey.x>=retiredHead.x&&instanceSurvey.x<=retiredHead.y)?1.-retiredHead.z:1.);');
      program.fragmentShader='varying float photoVisibility;\n'+program.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\n if(photoVisibility<.46)discard;');
    };
    source.material.customProgramCacheKey=()=> 'calibrated-fixture-exposure-v1';source.material.needsUpdate=true;
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{photograph:{value:source.material.map},retiredHead:measuredSignal.retiredHead,visibilityMap:{value:visibilityMap}},
      vertexShader:`uniform vec3 retiredHead;attribute vec2 instanceSurvey;varying vec2 tc;varying float strength;
        varying vec3 cameraOffset;uniform sampler2D visibilityMap;void main(){cameraOffset=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;tc=uv;
        strength=texture(visibilityMap,vec2(clamp((cameraPosition.x+100.5)/1001.,0.,1.),instanceSurvey.x)).r*((instanceSurvey.x>=retiredHead.x&&instanceSurvey.x<=retiredHead.y)?1.-retiredHead.z:1.);
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`,
      fragmentShader:fixtureShader+`varying vec3 cameraOffset;uniform sampler2D photograph;varying vec2 tc;varying float strength;out vec4 result;
        vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
        void main(){float fade=${adapter.chaseVisibility?"smoothstep(.34,1.52,length(cameraOffset))*fixtureFade(cameraPosition+cameraOffset,cameraPosition)":"1."};if(strength*fade<.035)discard;result=vec4(encode(texture(photograph,tc).rgb),fade*smoothstep(.03,.83,strength));}`,
      transparent:true,toneMapped:false,side:THREE.DoubleSide,depthTest:true,depthWrite:true});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;fixtureScene.add(mesh);fixtureCopies.push({mesh,source});
  });
  // Screen-space depth of previously reconstructed traffic furniture. The mask is generated from
  // its real visibility-weighted world geometry, so small signs also protect their actual edges.
  const furnitureDepthScene=new THREE.Scene(),furnitureDepthCopies=[];
  let furnitureDepth;
  const depthProgram=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{retiredHead:measuredSignal.retiredHead,visibilityMap:{value:visibilityMap}},
    vertexShader:`uniform vec3 retiredHead;attribute vec2 instanceSurvey;uniform sampler2D visibilityMap;varying float enabled,range;varying vec3 depthOffset;
      void main(){vec4 pos=modelMatrix*vec4(position,1.);depthOffset=pos.xyz-cameraPosition;range=length(depthOffset);
      enabled=texture(visibilityMap,vec2(clamp((cameraPosition.x+100.5)/1001.,0.,1.),instanceSurvey.x)).r*((instanceSurvey.x>=retiredHead.x&&instanceSurvey.x<=retiredHead.y)?1.-retiredHead.z:1.);
      gl_Position=projectionMatrix*viewMatrix*pos;}`,
    fragmentShader:fixtureShader+`varying float enabled,range;varying vec3 depthOffset;out vec4 result;void main(){if(enabled<.18)discard;float coverage=${adapter.chaseVisibility?"smoothstep(.34,1.52,length(depthOffset))*fixtureFade(cameraPosition+depthOffset,cameraPosition)":"1."};if(coverage<=fract(dot(floor(gl_FragCoord.xy),vec2(.754877666,.569840296))))discard;
      result=vec4(log2(1.+range)/12.,0.,0.,1.);}`,
    side:THREE.DoubleSide,depthTest:true,depthWrite:true,toneMapped:false,blending:THREE.NoBlending});
  for(const {source} of fixtureCopies){
    const mesh=new THREE.Mesh(source.geometry,depthProgram);mesh.matrixAutoUpdate=false;
    furnitureDepthScene.add(mesh);furnitureDepthCopies.push({mesh,source});
  }
  function measureFurniture(cam,bufferSize){
    const width=Math.ceil(bufferSize.x/2),height=Math.ceil(bufferSize.y/2);
    if(!furnitureDepth||furnitureDepth.width!==width||furnitureDepth.height!==height){
      furnitureDepth?.dispose();
      furnitureDepth=new THREE.WebGLRenderTarget(width,height,{depthBuffer:true,stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
      furnitureDepth.texture.colorSpace=THREE.NoColorSpace;
    }
    for(const {mesh,source} of furnitureDepthCopies){mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
    r.setRenderTarget(furnitureDepth);r.setClearColor(0,0);r.clear(true,true,false);original.call(r,furnitureDepthScene,cam);r.setRenderTarget(null);
    return furnitureDepth.texture;
  }
  const facadeGroup=adapter.entries.get('real-facade-detail').group;
  const facadeScene=new THREE.Scene(),facadeCopies=[];
  const lookupImage=await new THREE.TextureLoader().loadAsync(new URL('facade-visibility.png',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href).href);
  let facadeVisibility;try{adapter.check();facadeVisibility=adapter.nativeTexture(lookupImage);}finally{lookupImage.dispose();}
  facadeVisibility.flipY=false;facadeVisibility.colorSpace=THREE.NoColorSpace;facadeVisibility.generateMipmaps=false;
  facadeVisibility.magFilter=facadeVisibility.minFilter=THREE.LinearFilter;facadeVisibility.needsUpdate=true;
  const visibilityRows=facadeVisibility.image.height;
  async function surveyImage(file,nearest){
    const input=await new THREE.TextureLoader().loadAsync(new URL(file,new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href).href);
    let tex;try{adapter.check();tex=adapter.nativeTexture(input);}finally{input.dispose();}
    tex.colorSpace=THREE.NoColorSpace;tex.flipY=false;tex.generateMipmaps=false;
    tex.magFilter=tex.minFilter=nearest?THREE.NearestFilter:THREE.LinearFilter;tex.needsUpdate=true;return tex;
  }
  const [backgroundReference,fineImages,fineRanges,finePoses]=await Promise.all([
    surveyImage('facade-observed-baseline.png',false),surveyImage('registered-fine-facades.png',false),
    surveyImage('registered-fine-ranges.png',true),fetch(new URL('registered-fine-poses.json',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href)).then(r=>r.json())]);
  const terminalMaterial=await surveyImage('terminal-registered-material.png',false);
  const fineVP=new THREE.Matrix4(),fineState={value:0},fineEye=new THREE.Vector3();

  facadeGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('facadeSurvey',source.geometry.getAttribute('uv1'));
    const visibilityFunction=`float photoWeight(float index){
      float x=clamp(cameraPosition.x+45.,0.,511.);
      return texture2D(availability,vec2((mod(index,4.)*512.+x+.5)/2048.,(floor(index/4.)+.5)/rowCount)).r;
    }`;
    source.material.onBeforeCompile=shader=>{
      shader.uniforms.availability={value:facadeVisibility};shader.uniforms.rowCount={value:visibilityRows};
      shader.vertexShader='attribute vec2 facadeSurvey;uniform sampler2D availability;uniform float rowCount;varying float wallSupport;\n'+visibilityFunction+'\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwallSupport=photoWeight(facadeSurvey.x);');
      shader.fragmentShader='varying float wallSupport;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(wallSupport<.42)discard;');
    };
    source.material.customProgramCacheKey=()=> 'registered-wall-photo-v2';source.material.needsUpdate=true;
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{image:{value:source.material.map},availability:{value:facadeVisibility},rowCount:{value:visibilityRows},previous:{value:null},oldPhotos:{value:backgroundReference},furnitureMask:{value:null},terminalMaterial:{value:terminalMaterial},fineColors:{value:fineImages},fineRanges:{value:fineRanges},fineVP:{value:fineVP},fineSlot:fineState,fineEye:{value:fineEye}},
      vertexShader:`attribute vec2 facadeSurvey;uniform sampler2D availability;uniform float rowCount;
        varying vec3 projectiveUV,worldPoint;varying float confidence;`+visibilityFunction+`
        void main(){worldPoint=(modelMatrix*vec4(position,1.)).xyz;projectiveUV=vec3(uv*facadeSurvey.y,facadeSurvey.y);
          confidence=photoWeight(facadeSurvey.x);
          gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform sampler2D image,previous,oldPhotos,fineColors,fineRanges,terminalMaterial,furnitureMask;uniform mat4 fineVP;uniform vec3 fineEye;uniform float fineSlot;varying vec3 projectiveUV,worldPoint;varying float confidence;out vec4 result;
        vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
        void main(){
          if(confidence<.10)discard;vec4 rgba=texture(image,projectiveUV.xy/projectiveUV.z);if(rgba.a<.65)discard;
          vec3 proposed=encode(rgba.rgb);ivec2 p=ivec2(gl_FragCoord.xy),hi=textureSize(previous,0)-1;
          vec3 lum=vec3(.2126,.7152,.0722);float l=dot(texelFetch(previous,p,0).rgb,lum);
          float a=min(dot(texelFetch(previous,clamp(p+ivec2(2,0),ivec2(0),hi),0).rgb,lum),dot(texelFetch(previous,clamp(p-ivec2(2,0),ivec2(0),hi),0).rgb,lum));
          float b=min(dot(texelFetch(previous,clamp(p+ivec2(0,2),ivec2(0),hi),0).rgb,lum),dot(texelFetch(previous,clamp(p-ivec2(0,2),ivec2(0),hi),0).rgb,lum));
          float narrow=smoothstep(.075,.21,max(a,b)-l)*(1.-smoothstep(.05,.16,min(abs(a-l),abs(b-l))));
          float guard=narrow*smoothstep(.065,.21,dot(proposed,lum)-l);
          vec2 uv0=projectiveUV.xy/projectiveUV.z;
          vec4 fit=texture(oldPhotos,uv0);vec3 current=texelFetch(previous,p,0).rgb;
          vec3 sight=normalize(worldPoint-cameraPosition);float altitude=asin(clamp(sight.z,0.,1.))/1.57079632679;
          vec3 openSky=mix(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'},${adapter.chaseVisibility?gradeSkySource('vec3(109.,163.,210.)'):'vec3(109.,163.,210.)'},smoothstep(0.,1.,altitude))/255.;
          if(sight.z>.0&&max(max(abs(current.r-openSky.r),abs(current.g-openSky.g)),abs(current.b-openSky.b))<.027)discard;
          ivec2 size=textureSize(furnitureMask,0),coord=ivec2(gl_FragCoord.xy*vec2(size)/vec2(textureSize(previous,0)));
          float wallRange=length(worldPoint-cameraPosition);
          for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){
            vec4 object=texelFetch(furnitureMask,clamp(coord+ivec2(dx,dy),ivec2(0),size-1),0);
            if(object.a>.50&&exp2(object.r*12.)-1.<wallRange*1.08+1.2)discard;
          }
          vec3 residual=current-proposed,expected=fit.rgb-proposed;
          float expectedSize=length(expected),actualSize=length(residual);
          float agrees=dot(expected,residual)/max(.001,expectedSize*actualSize);
          float change=dot(abs(current-fit.rgb),vec3(1./3.));
          float weight=fit.a*(1.-smoothstep(.077,.247,change))*smoothstep(.16,.80,agrees);
          vec4 clip=fineVP*vec4(worldPoint,1.);
          if(clip.w>4.&&distance(cameraPosition,fineEye)<33.){
            vec2 px=vec2(576.+576.*clip.x/clip.w,400.-400.*clip.y/clip.w)-vec2(424.,22.);
            vec2 st=px/vec2(306.,221.);
            if(all(greaterThan(st,vec2(.002)))&&all(lessThan(st,vec2(.998)))){
              vec2 tc=(vec2(mod(fineSlot,4.),floor(fineSlot/4.))+st)/vec2(4.,float(textureSize(fineColors,0).y)/221.);vec4 fine=texture(fineColors,tc);
              vec2 zr=texture(fineRanges,tc).rg;float depth=dot(floor(255.*zr+.5),vec2(256.,1.))/24.;
              float previousMatches=1.-smoothstep(.030,.105,dot(abs(current-fine.rgb),vec3(1./3.)));
              float sameOrBehind=smoothstep(.78,.95,clip.w/max(depth,1.));
              float authoritative=(1.-smoothstep(1.,4.,distance(cameraPosition,fineEye)))*smoothstep(.45,.74,fine.a);
              float geometry=max(authoritative,smoothstep(.32,.70,fine.a)*sameOrBehind);
              weight*=1.-geometry*max(previousMatches,(1.-smoothstep(4.,17.,distance(cameraPosition,fineEye)))*.99);
            }
          }
          if(distance(cameraPosition,vec3(172.333955,-.225796,4.90696))<5.&&distance(fineEye,vec3(172.333955,-.225796,4.90696))<1.){
            vec2 screenPos=vec2(576.+576.*clip.x/clip.w,400.-400.*clip.y/clip.w);
            vec2 nearUV=(screenPos-vec2(463.,196.))/vec2(269.,84.);
            if(all(greaterThan(nearUV,vec2(0.)))&&all(lessThan(nearUV,vec2(1.)))){
              vec4 measured=texture(terminalMaterial,nearUV);
              float local=1.-smoothstep(1.,5.,distance(cameraPosition,fineEye));
              weight*=1.-measured.a*local*(.78+.22*(1.-smoothstep(.04,.14,dot(abs(current-measured.rgb),vec3(1./3.)))));
            }
          }
          if(weight<.035)discard;guard=1.-(1.-guard)*weight;

          result=vec4(proposed,rgba.a*smoothstep(.10,.84,confidence)*(1.-.94*guard));
        }`,transparent:true,toneMapped:false,side:THREE.DoubleSide,depthTest:true,depthWrite:false});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;facadeScene.add(mesh);facadeCopies.push({mesh,source});
  });
  let finishedSkyFrame;
  function copyFinishedSkyFrame(gl,width,height){
    if(!finishedSkyFrame||finishedSkyFrame.image.width!==width||finishedSkyFrame.image.height!==height){
      finishedSkyFrame?.dispose();
      finishedSkyFrame=new THREE.DataTexture(new Uint8Array(width*height*4),width,height);
      finishedSkyFrame.colorSpace=THREE.NoColorSpace;
      finishedSkyFrame.generateMipmaps=false;finishedSkyFrame.flipY=false;
      finishedSkyFrame.minFilter=finishedSkyFrame.magFilter=THREE.NearestFilter;
      finishedSkyFrame.needsUpdate=true;
      r.initTexture(finishedSkyFrame);
    }
    const dst=r.properties.get(finishedSkyFrame).__webglTexture;
    const previous=gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.bindTexture(gl.TEXTURE_2D,dst);
    gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,width,height);
    gl.bindTexture(gl.TEXTURE_2D,previous);
    return finishedSkyFrame;
  }
  const revealGroup=adapter.entries.get('confirmed-street-reveals').group;
  const revealScene=new THREE.Scene(),revealCopies=[];
  revealGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('measurement',source.geometry.getAttribute('uv1'));
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{photo:{value:source.material.map},prior:{value:null}},
      vertexShader:`attribute vec2 measurement;varying vec2 tex;varying vec3 location;varying float strength,kind;
        void main(){tex=uv;strength=measurement.x;kind=measurement.y;location=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(location,1.);}`,
      fragmentShader:`uniform sampler2D photo,prior;varying vec2 tex;varying vec3 location;varying float strength,kind;out vec4 result;
        vec3 encode(vec3 t){return mix(12.92*t,1.055*pow(max(vec3(0.),t),vec3(1./2.4))-.055,step(vec3(.0031308),t));}
        void main(){vec3 ref=vec3(172.333955,-.225796,4.90696);float travel=distance(ref,cameraPosition);
          float angle=distance(normalize(location-ref),normalize(location-cameraPosition));
          float w=strength*(1.-smoothstep(8.,32.,travel))*(1.-smoothstep(.025,.135,angle));if(w<.025)discard;
          vec3 old=texelFetch(prior,ivec2(gl_FragCoord.xy),0).rgb,color=encode(texture(photo,tex).rgb);
          vec3 lum=vec3(.2126,.7152,.0722);float gain=dot(color-old,lum);
          float h=asin(clamp(normalize(location-cameraPosition).z,0.,1.))/1.57079632679;
          vec3 blue=mix(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'},${adapter.chaseVisibility?gradeSkySource('vec3(109.,163.,210.)'):'vec3(109.,163.,210.)'},smoothstep(0.,1.,h))/255.;
          if(normalize(location-cameraPosition).z>0.&&max(max(abs(old.r-blue.r),abs(old.g-blue.g)),abs(old.b-blue.b))<.027)discard;
          if(kind<15.){
            // An independently confirmed distant opaque surface keeps its measured exposure and true window contrast.
            float local=1.-smoothstep(3.5,15.,travel);float face=1.-smoothstep(.018,.065,angle);
            float support=w*local*face;if(support<.05)discard;
            result=vec4(mix(old,color,support),1.);return;
          }
          if(gain<.013)discard;w*=smoothstep(.013,.075,gain);
          result=vec4(max(old,mix(old,color,w)),1.);}`,depthTest:true,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;revealScene.add(mesh);revealCopies.push({mesh,source});
  });
  const evidenceMap=await surveyImage('original-visibility.png',true);
  const evidenceCameras=await fetch(new URL('original-visibility.json',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href)).then(res=>res.json());
  const evidenceEye=new THREE.Vector3(), evidenceSlot={value:0};
  const [visibleColors,visibleLabels,visibilityCameras]=await Promise.all([
    surveyImage('street-visibility-color.jpg',false),surveyImage('street-visibility-class.png',true),
    fetch(new URL('road-visibility-poses.json',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href)).then(r=>r.json())]);
  const physicalVisibility={visibleColors:{value:visibleColors},visibleLabels:{value:visibleLabels},
    physicalSlots:{value:new THREE.Vector3()},visibleEye0:{value:new THREE.Vector3()},visibleEye1:{value:new THREE.Vector3()},
    visibleEye2:{value:new THREE.Vector3()},physicalGrid:{value:new THREE.Vector2(...visibilityCameras.grid)}};
  const ranked=visibilityCameras.centers.map((p,i)=>({p,i,dist:0})),lastEye=new THREE.Vector3(Infinity,Infinity,Infinity);
  function updatePhotographicVisibility(cam){
    if(lastEye.equals(cam.position))return;
    lastEye.copy(cam.position);
    for(const w of ranked)w.dist=(w.p[0]-cam.position.x)**2+(w.p[1]-cam.position.y)**2+(w.p[2]-cam.position.z)**2;
    ranked.sort((a,b)=>a.dist-b.dist);
    let fitted=ranked.slice(0,3);
    for(let j=0;j<3;j++){physicalVisibility['visibleEye'+j].value.fromArray(fitted[j].p);physicalVisibility.physicalSlots.value.setComponent(j,fitted[j].i);}
  }
  const actualSurfaceWitness=`
    uniform sampler2D visibleColors,visibleLabels;uniform vec3 physicalSlots,visibleEye0,visibleEye1,visibleEye2;uniform vec2 physicalGrid;
    vec4 compareOriginal(vec3 point,vec3 eye,float slot,float kind,vec3 before,vec3 proposed){
      vec3 d=normalize(point-eye);float elevation=asin(clamp(d.z,-1.,1.));
      if(elevation< -1.015||elevation>.955)return vec4(0.);
      vec2 st=vec2(fract(.5+atan(d.y,d.x)/6.28318530718),(elevation+1.02)/1.98);
      st=clamp(st,vec2(.5/1280.,.5/288.),vec2(1.-.5/1280.,1.-.5/288.));
      vec2 uv=(vec2(mod(slot,physicalGrid.x),floor(slot/physicalGrid.x))+st)/physicalGrid;
      float k=floor(texture(visibleLabels,uv).r*255.+.5);
      float parallax=length(d-normalize(point-cameraPosition)),range=length(eye-cameraPosition);
      float weight=(1.-smoothstep(.14,.55,parallax))*(1.-smoothstep(8.,24.,range));
      if(k>11.)return vec4(0.);
      if(abs(k-6.)<.25)return vec4(0.,0.,weight,weight);
      if(abs(k-kind)>.4)return vec4(0.,0.,weight,0.);
      vec3 obs=texture(visibleColors,uv).rgb;
      float newer=dot(abs(proposed-obs),vec3(1./3.)),older=dot(abs(before-obs),vec3(1./3.));
      return vec4(weight,weight*clamp(older-newer,-.15,.15),0.,0.);
    }
    float surfaceGain(vec3 point,float kind,vec3 before,vec3 proposed){
      vec4 a=compareOriginal(point,visibleEye0,physicalSlots.x,kind,before,proposed);
      vec4 b=compareOriginal(point,visibleEye1,physicalSlots.y,kind,before,proposed);
      vec4 c=compareOriginal(point,visibleEye2,physicalSlots.z,kind,before,proposed);
      vec4 total=a+b+c;
      if(max(a.w,max(b.w,c.w))>.50 || total.z>total.x*.65+.30)return 0.;
      if(total.x<.72)return .10;
      float gain=total.y/max(.001,total.x);
      return smoothstep(-.009,.022,gain)*mix(.45,1.,smoothstep(.8,1.8,total.x));
    }
  `;
  const sourceGroup=adapter.entries.get('original-camera-surfaces').group;
  const sourceScene=new THREE.Scene(),sourceCopies=[];
  sourceGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('stereoEvidence',source.geometry.getAttribute('uv1'));
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,
      uniforms:{...physicalVisibility,photo:{value:source.material.map},prior:{value:null},furnitureMask:{value:null},evidenceMap:{value:evidenceMap},evidenceEye:{value:evidenceEye},evidenceSlot:evidenceSlot},
      vertexShader:`attribute vec2 stereoEvidence;varying vec2 tex,observation;varying vec3 location;
        void main(){tex=uv;observation=stereoEvidence;location=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(location,1.);}`,
      fragmentShader:actualSurfaceWitness+`uniform sampler2D photo,prior,furnitureMask,evidenceMap;uniform vec3 evidenceEye;uniform float evidenceSlot;varying vec2 tex,observation;varying vec3 location;out vec4 result;
        const vec3 eyes[14]=vec3[14](vec3(72.5751313,1.3694819,1.3730573),vec3(92.6568471,1.7037085,1.4160141),vec3(108.8350021,1.8940620,1.4407186),vec3(120.8297711,1.9540920,1.3304093),vec3(133.0117505,1.4743105,1.2324296),vec3(145.8586303,0.4860324,1.2005703),vec3(154.6914557,0.0325393,1.1368009),vec3(159.1361654,-0.0976926,1.1279255),vec3(167.6061388,-0.2102597,1.1665357),vec3(171.3608033,-0.2069150,1.1721152),vec3(181.8192573,-0.0902264,1.1605549),vec3(185.6644367,-0.0370478,1.1650610),vec3(195.0864201,0.1531312,1.2285642),vec3(211.1914616,0.4769158,1.4023423));
        vec3 encode(vec3 t){return mix(12.92*t,1.055*pow(max(t,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),t));}
        void main(){vec3 eye=eyes[int(observation.x+.5)],ray=normalize(location-cameraPosition);
          float angle=length(normalize(location-eye)-ray),travel=length(eye-cameraPosition);
          float w=clamp(observation.y,0.,1.)*(1.-smoothstep(.055,.19,angle))*(1.-smoothstep(11.,45.,travel));
          if(w<.065)discard;
          ivec2 pixel=ivec2(gl_FragCoord.xy);
          vec3 difference=location-evidenceEye;
          vec3 ep=vec3(dot(difference,vec3(0.0144949576,-0.9998949426,0.0000000000)),dot(difference,vec3(-0.2010567964,-0.0029146159,-0.9795752496)),dot(difference,vec3(0.9794723380,0.0141989017,-0.2010779211)));
          if(ep.z>1.){
            vec2 st=ep.xy/ep.z*vec2(1080./1024.,1080./640.)+.5;
            if(all(greaterThan(st,vec2(.005)))&&all(lessThan(st,vec2(.995)))){
              vec2 cell=vec2(mod(evidenceSlot,6.),floor(evidenceSlot/6.));
              vec4 testimony=texture(evidenceMap,(cell+st)/vec2(6.,float(textureSize(evidenceMap,0).y)/320.));
              float testRange=exp2(testimony.b*255./18.)-1.;
              if(testimony.r>.5 && (testimony.a<.5 || testRange<ep.z*1.22+2.))discard;
              if(testimony.a>.5&&testRange<ep.z*.79-1.&&distance(evidenceEye,cameraPosition)<9.)discard;
            }
          }
          vec3 was=texelFetch(prior,pixel,0).rgb,observed=encode(texture(photo,tex).rgb);
          float h=asin(clamp(ray.z,0.,1.))/1.57079632679;
          vec3 sky=mix(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'},${adapter.chaseVisibility?gradeSkySource('vec3(109.,163.,210.)'):'vec3(109.,163.,210.)'},smoothstep(0.,1.,h))/255.;
          if(ray.z>0.&&all(lessThan(abs(was-sky),vec3(.027))))discard;
          ivec2 sz=textureSize(furnitureMask,0),p=ivec2(gl_FragCoord.xy*vec2(sz)/vec2(textureSize(prior,0)));
          for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){
            vec4 f=texelFetch(furnitureMask,clamp(p+ivec2(dx,dy),ivec2(0),sz-1),0);
            if(f.a>.5 && exp2(f.r*12.)-1.<length(location-cameraPosition)*1.08+1.2)discard;
          }
          w*=surfaceGain(location,floor(fract(observation.x+.0001)*16.+.5),was,observed);
          if(w<.055)discard;
          float before=max(max(was.r,was.g),was.b),after=max(max(observed.r,observed.g),observed.b);
          if(after<.265 && before>after+.008)discard;
          result=vec4(mix(was,observed,w),1.);`+ '}',
      side:THREE.DoubleSide,depthTest:true,depthWrite:true,toneMapped:false});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;sourceScene.add(mesh);sourceCopies.push({source,mesh});
  });
  const contact=await installTeslaContact(adapter);
  const hood=hoodSurface(adapter);
  const opening=hoodSurface(adapter,'opening-road-observations');
  const groundGroup=adapter.entries.get('roadbed-from-observers').group;
  const groundScene=new THREE.Scene(),groundCopies=[];
  groundGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{...physicalVisibility,map:{value:source.material.map},prior:{value:null},furnitureMask:{value:null}},
      vertexShader:`varying vec2 st;varying vec3 location;void main(){st=uv;location=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(location,1.);}`,
      fragmentShader:actualSurfaceWitness+`uniform sampler2D map,prior,furnitureMask;varying vec2 st;varying vec3 location;out vec4 result;
        vec3 encode(vec3 t){return mix(12.92*t,1.055*pow(max(t,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),t));}
        void main(){vec4 measured=texture(map,st);if(measured.a<.43)discard;
          vec3 sight=location-cameraPosition;float range=length(sight);
          if(sight.z>=-.05 || range<3.)discard;
          vec3 old=texelFetch(prior,ivec2(gl_FragCoord.xy),0).rgb,col=encode(measured.rgb);
          vec2 screen=gl_FragCoord.xy/vec2(textureSize(prior,0));vec4 occ=texture(furnitureMask,screen);
          if(occ.a>.5&&exp2(occ.r*12.)-1.<range*1.06+.8)discard;
          float w=smoothstep(.42,.83,measured.a)*(1.-smoothstep(115.,200.,range));
          w*=surfaceGain(location,step(.5,st.y),old,col);
          if(w<.045)discard;
          if(max(max(col.r,col.g),col.b)<.265&&max(max(old.r,old.g),old.b)>max(max(col.r,col.g),col.b)+.01)discard;
          result=vec4(mix(old,col,w),1.);}`,toneMapped:false,side:THREE.DoubleSide,depthTest:true,depthWrite:true});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;groundScene.add(mesh);groundCopies.push({source,mesh});
  });
  const surveyTexture=await new THREE.TextureLoader().loadAsync(new URL('./intersection-ground-consensus.png',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href).href);
  surveyTexture.flipY=false;surveyTexture.colorSpace=THREE.NoColorSpace;
  const heightsResponse=await fetch(new URL('./intersection-ground-heights.bin',new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/measured-background.mjs',location.origin).href));if(!heightsResponse.ok)throw new Error('Road height grid HTTP '+heightsResponse.status);
  const heights=new Float32Array(await heightsResponse.arrayBuffer());
  const nx=156,ny=31,terrain=new THREE.BufferGeometry(),xyz=[],roadUV=[],indices=[];
  if(heights.length!==nx*ny)throw new Error('Road height grid length');
  for(let row=0;row<ny;row++)for(let col=0;col<nx;col++){
    const i=row*nx+col;xyz.push(159+col*.6,-8.5+row*.6,heights[i]+.026);roadUV.push((col*12+.5)/1861,(row*12+.5)/361);
    if(row+1<ny && col+1<nx)indices.push(i,i+1,i+nx,i+1,i+nx+1,i+nx);
  }
  const realm=r.domElement.ownerDocument.defaultView;terrain.setAttribute('position',new THREE.BufferAttribute(new realm.Float32Array(xyz),3));terrain.setAttribute('uv',new THREE.BufferAttribute(new realm.Float32Array(roadUV),2));terrain.setIndex(new THREE.BufferAttribute(new realm.Uint16Array(indices),1));
  const streetPhoto=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,toneMapped:false,side:THREE.DoubleSide,depthTest:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    uniforms:{map:{value:surveyTexture},previous:{value:null},furnitureMask:{value:null}},
    vertexShader:`varying vec2 tc;varying vec3 loc;void main(){tc=uv;loc=position;gl_Position=projectionMatrix*viewMatrix*vec4(loc,1.);}`,
    fragmentShader:`uniform sampler2D map,previous,furnitureMask;varying vec2 tc;varying vec3 loc;out vec4 result;
    void main(){vec4 photo=texture(map,tc);vec3 ray=loc-cameraPosition;float dist=length(ray);
      float oblique=-ray.z/max(dist,.1);
      float w=.91*photo.a*smoothstep(.025,.075,oblique)*(1.-smoothstep(68.,98.,dist));if(w<.012)discard;
      vec2 st=gl_FragCoord.xy/vec2(textureSize(previous,0));vec4 f=texture(furnitureMask,st);
      if(f.a>.5&&exp2(f.r*12.)-1.<dist*1.08+1.)discard;
      vec3 was=texelFetch(previous,ivec2(gl_FragCoord.xy),0).rgb;
      float roadHeight=-ray.z;
      // The bed was verified from an elevated view along the avenue. Other angles keep their own calibrated photographs.
      w*=smoothstep(2.75,3.85,roadHeight)*smoothstep(.79,.955,ray.x/max(length(ray.xy),.01));
      if(w<.012)discard;
      w*=mix(1.,smoothstep(19.,26.,dist),smoothstep(3.6,5.,roadHeight));
      float lo=min(min(was.r,was.g),was.b),hi=max(max(was.r,was.g),was.b);
      float whiteLine=smoothstep(.43,.69,lo)*(1.-smoothstep(.07,.18,hi-lo))*smoothstep(.035,.105,dot(was-photo.rgb,vec3(.299,.587,.114)));
      float warmPaint=smoothstep(.09,.22,was.r-was.b)*smoothstep(.045,.12,was.g-was.b)*smoothstep(.17,.32,was.r);
      w*=1.-max(whiteLine,warmPaint);
      if(w<.012)discard;
      result=vec4(mix(was,photo.rgb,w),1.);}`});
  const surveyedRoad=new THREE.Scene();surveyedRoad.add(new THREE.Mesh(terrain,streetPhoto));
  const sourceExposure=await surveyImage('registered-source-exposure-envelope.png',true);
  const measuredStreetDepth=await surveyImage('nearer-original-street-depth.png',true);
  const nearVP=new THREE.Matrix4().fromArray([0.02158648391870478, 0.4311676913362918, 0.979589881687871, 0.9794723379546924, -1.4890844612177536, 0.006250414048162596, 0.014200605659861785, 0.014198901689420826, -1.0011808887818138e-16, 2.1007059019256715, -0.20110205194435024, -0.2010779211459648, -4.056313164161011, -84.61150210298509, -168.4266285947449, -167.80645460975262]);
  const flowGroup=adapter.entries.get('flow-measured-facades').group;
  const flowScene=new THREE.Scene(),flowCopies=[];
  flowGroup.traverse(source=>{
    if(!source.isMesh||!source.material.map)return;
    source.geometry.setAttribute('flowFit',source.geometry.getAttribute('uv1'));
    const registered=source.geometry.getAttribute('flowFit').getX(0)>=177-.25;
    const closeSurface=source.geometry.getAttribute('flowFit').getX(0)>=194-.25;
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,toneMapped:false,side:THREE.DoubleSide,depthTest:!registered,depthWrite:!registered,
      uniforms:{...physicalVisibility,map:{value:source.material.map},prior:{value:null},furnitureMask:{value:null},closeSurface:{value:closeSurface?1:0},sourceExposure:{value:sourceExposure},nearDepth:{value:measuredStreetDepth},nearVP:{value:nearVP},calibrated:{value:registered?1:0},fineColors:{value:fineImages},fineRanges:{value:fineRanges},fineVP:{value:fineVP},fineSlot:fineState,fineEye:{value:fineEye}},
      vertexShader:`attribute vec2 flowFit;varying vec2 st,fit;varying vec3 loc;void main(){st=uv;fit=flowFit;loc=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(loc,1.);}`,
      fragmentShader:actualSurfaceWitness+`uniform sampler2D map,prior,furnitureMask,fineColors,fineRanges;uniform mat4 fineVP;uniform vec3 fineEye;uniform float fineSlot,calibrated,closeSurface;uniform sampler2D nearDepth,sourceExposure;uniform mat4 nearVP;varying vec2 st,fit;varying vec3 loc;out vec4 result;
      const vec3 observers[195]=vec3[195](vec3(0.00000000,-0.00000000,1.80000000), vec3(4.10199562,0.02231398,1.71885694), vec3(14.48416145,0.08518115,1.64224617), vec3(20.73339846,0.27084287,1.61597127), vec3(27.67763542,0.42798270,1.58416250), vec3(31.30612540,0.50432517,1.56361466), vec3(38.51881826,0.64777526,1.52405656), vec3(42.17239808,0.73497747,1.50045744), vec3(49.56339375,0.92295380,1.46382126), vec3(53.28548190,0.99878231,1.45223078), vec3(60.79721047,1.12483256,1.42775632), vec3(64.64867143,1.19563779,1.40568084), vec3(72.57513127,1.36948187,1.37305734), vec3(76.33698560,1.43376255,1.39398648), vec3(84.49043116,1.59271746,1.42543404), vec3(88.58656692,1.65388155,1.42857358), vec3(96.72487639,1.74829773,1.41495373), vec3(100.78509804,1.80287519,1.43243348), vec3(108.83500213,1.89406199,1.44071863), vec3(112.83006039,1.92870335,1.44252987), vec3(120.82977109,1.95409200,1.33040928), vec3(124.86944061,1.86087040,1.28795753), vec3(133.01175047,1.47431048,1.23242955), vec3(137.22728150,1.15447198,1.22393810), vec3(145.85863029,0.48603242,1.20057028), vec3(150.26235696,0.23024966,1.18568208), vec3(159.13616543,-0.09769264,1.12792548), vec3(163.51940851,-0.18900618,1.14382408), vec3(171.36080329,-0.20691504,1.17211519), vec3(174.69256463,-0.18285053,1.16844647), vec3(183.37773444,-0.06817582,1.16080736), vec3(187.06872785,-0.01206183,1.17066493), vec3(195.08642009,0.15313124,1.22856418), vec3(199.96673500,0.22238768,1.27629660), vec3(211.19146160,0.47691581,1.40234230), vec3(221.90477923,0.63458036,1.42079598), vec3(246.56828275,4.22536214,1.33131598), vec3(255.54383933,5.27438204,1.31625157), vec3(102.12332199,1.82160481,1.43637905), vec3(108.83500213,1.89406199,1.44071863), vec3(111.51169116,1.91727170,1.44193216), vec3(120.82977109,1.95409200,1.33040928), vec3(123.53634967,1.89163353,1.30196661), vec3(126.19458116,1.80531445,1.27322533), vec3(133.01175047,1.47431048,1.23242955), vec3(135.83615626,1.26001869,1.22674028), vec3(138.64414477,1.03737175,1.22120306), vec3(148.80912716,0.31465797,1.19059518), vec3(151.72395953,0.16500524,1.16955130), vec3(159.13616543,-0.09769264,1.12792548), vec3(164.86802952,-0.19601983,1.15131891), vec3(171.36080329,-0.20691504,1.17211519), vec3(174.69256463,-0.18285053,1.16844647), vec3(183.37773444,-0.06817582,1.16080736), vec3(186.45047877,-0.02264522,1.16725001), vec3(189.01990405,0.02251471,1.18479245), vec3(195.08642009,0.15313124,1.22856418), vec3(211.19146160,0.47691581,1.40234230), vec3(216.72604393,0.55825413,1.43523016), vec3(226.75673892,0.71929800,1.45087577), vec3(229.13020489,0.88178575,1.44628108), vec3(234.08029452,1.66598085,1.43147893), vec3(237.83872550,2.52454604,1.40389889), vec3(241.57756130,3.31119588,1.38433855), vec3(244.06881816,3.80843925,1.35288596), vec3(248.93954042,4.58962231,1.32123006), vec3(252.76344003,5.04953814,1.32293505), vec3(255.54383933,5.27438204,1.31625157), vec3(258.04257774,5.39711564,1.31159466), vec3(266.18177529,5.55954636,1.30239256), vec3(269.14543489,5.59248573,1.28819208), vec3(272.07850910,5.62170605,1.28091874), vec3(274.56341756,5.62689069,1.27686945), vec3(280.61362974,5.71621670,1.26289407), vec3(285.38881915,5.74274415,1.23813087), vec3(287.85698944,5.76440012,1.24078284), vec3(290.26081255,5.81280073,1.23472284), vec3(295.95104198,5.90281251,1.22928187), vec3(310.72379898,6.21459839,1.00582159), vec3(314.69170495,6.40811326,1.15198673), vec3(317.77364483,6.32048210,0.96565393), vec3(324.80382343,6.35484792,0.98643865), vec3(330.42554594,6.57389989,0.88857880), vec3(334.30047360,6.55625835,0.78709227), vec3(370.43074600,6.61545726,-0.03178607), vec3(381.78471428,6.50095334,-0.28604847), vec3(399.41261268,6.63079133,-0.55485921), vec3(406.66461532,6.76051724,-0.60263724), vec3(409.95712773,6.77692418,-0.62625452), vec3(420.31351761,6.91966493,-0.72384317), vec3(422.86265036,6.96516999,-0.75067222), vec3(425.30203601,7.08985233,-0.75450776), vec3(432.58699818,7.18581962,-0.83243375), vec3(437.56106291,7.29547798,-0.86150673), vec3(440.07005129,7.35841910,-0.86426183), vec3(442.84051572,7.40915630,-0.89351920), vec3(448.26939672,7.52496158,-0.95660319), vec3(452.37718573,7.61782212,-0.97971508), vec3(459.53286813,7.77623258,-1.00919750), vec3(466.02066366,7.87873446,-1.01553982), vec3(469.43339246,7.92581051,-1.01142987), vec3(472.83663325,7.98352592,-1.01027633), vec3(475.16845273,8.04742604,-1.02853385), vec3(483.52088740,8.27011733,-1.10057716), vec3(485.85813476,8.36104290,-1.11598621), vec3(489.64108073,8.51688246,-1.17441428), vec3(493.69795505,8.68806339,-1.19961986), vec3(500.33706159,8.88680035,-1.25752252), vec3(502.78654960,9.02491475,-1.26500504), vec3(505.42794005,9.12117756,-1.30352491), vec3(508.25766409,9.22191753,-1.32212510), vec3(515.06049494,9.31768916,-1.37488680), vec3(517.92976384,9.36225368,-1.38194496), vec3(520.90033753,9.44640707,-1.39863371), vec3(523.85629954,9.51927145,-1.41761894), vec3(529.51601179,9.66088137,-1.45597921), vec3(533.33367286,9.72702083,-1.48568482), vec3(535.73717919,9.75118796,-1.50698499), vec3(539.31137730,9.78249323,-1.52247870), vec3(544.98655160,9.86992049,-1.54785463), vec3(548.24734354,9.90228969,-1.55748310), vec3(551.04199261,9.92445906,-1.55310274), vec3(553.56151716,9.99584616,-1.55064395), vec3(558.72123206,10.12445102,-1.58356544), vec3(566.53168699,10.44143082,-1.63559156), vec3(569.02096574,10.54973671,-1.64985405), vec3(576.67391932,10.85223543,-1.74427965), vec3(579.45754341,10.93133681,-1.78652957), vec3(583.31207792,10.98649671,-1.83208820), vec3(593.20446894,11.07127175,-1.92690980), vec3(596.07640141,11.12593205,-1.94929010), vec3(598.55752796,11.12563252,-1.96878194), vec3(603.27778751,11.20987065,-2.00528032), vec3(608.13532105,11.43868375,-2.04550718), vec3(610.75120598,11.55376704,-2.05674671), vec3(613.83888086,11.66069982,-2.04217360), vec3(618.83087316,11.82261343,-2.01970334), vec3(623.84395555,11.80401801,-2.03782690), vec3(626.21963898,11.83496382,-2.02350908), vec3(628.56144496,11.93680087,-2.00550217), vec3(631.02972010,11.94704061,-2.00229391), vec3(636.91655709,11.96415044,-1.98102232), vec3(639.38673713,11.98413752,-1.97854693), vec3(643.29156359,12.09493797,-1.96104857), vec3(647.03204658,12.14738184,-1.97463157), vec3(652.07665608,12.22715038,-2.00878814), vec3(654.68135375,12.30115876,-2.00406515), vec3(658.27453148,12.42077717,-2.00789072), vec3(662.41780716,12.54635515,-2.00049502), vec3(667.63814835,12.71866016,-2.00809708), vec3(671.65660813,12.88329660,-2.01843240), vec3(674.21044967,12.98028952,-2.03042667), vec3(676.73560810,13.07895579,-2.04222976), vec3(683.02473329,13.21801655,-2.07517526), vec3(685.51581715,13.27486433,-2.09935846), vec3(688.91295488,13.35483891,-2.13359336), vec3(692.36296709,13.44650608,-2.16139784), vec3(699.24394440,13.61840371,-2.18440410), vec3(702.67806317,13.70659130,-2.22790535), vec3(706.82310049,13.75537523,-2.28564388), vec3(709.63150777,13.78264375,-2.34374978), vec3(715.31518251,13.85061201,-2.46515617), vec3(718.16509968,13.91125925,-2.50514239), vec3(721.12182045,13.92640393,-2.56145236), vec3(723.89604173,13.94916318,-2.59185852), vec3(729.52157937,14.16089267,-2.67672303), vec3(731.90718749,14.21075040,-2.68209223), vec3(734.30333930,14.34910652,-2.68003256), vec3(737.65641474,14.48063061,-2.83425287), vec3(743.70436212,14.63736596,-2.96189646), vec3(746.22485989,14.71127257,-3.05112211), vec3(748.58136173,14.79448618,-3.12246187), vec3(750.94767982,14.85539761,-3.19566828), vec3(755.98110710,14.98439018,-3.30443104), vec3(759.38469887,15.06726948,-3.38110063), vec3(761.68957680,15.16339272,-3.42476149), vec3(764.94454523,15.36946953,-3.51582404), vec3(-15.49868122,-0.22947901,5.50505718), vec3(-11.54710542,0.41942149,5.46230407), vec3(-4.16852172,-0.49227001,5.43853783), vec3(8.07959957,-0.01872249,5.42813645), vec3(22.37591411,0.28388194,5.36970423), vec3(37.10625514,0.69456388,5.30222561), vec3(52.36233951,0.96195277,5.23391409), vec3(68.48195243,1.32744005,5.28577918), vec3(76.63662571,1.50783413,5.28059755), vec3(84.75769979,1.59894362,5.29398226), vec3(100.77207855,1.98848126,5.25246169), vec3(116.98102113,2.51203325,5.09612107), vec3(134.16495464,1.03884032,5.05372813), vec3(151.49399231,-0.16321438,5.03151382), vec3(163.98873768,-0.32560418,4.97425484), vec3(169.97178753,-0.28760289,4.92410447), vec3(172.33395517,-0.22579580,4.90696000), vec3(172.33395517,-0.22579580,4.90696000));
      vec3 encode(vec3 c){return mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),c));}
      void main(){
        vec3 eye=observers[int(fit.x+.5)];vec3 direction=normalize(loc-cameraPosition);float range=distance(cameraPosition,loc);
        float parallax=length(normalize(loc-eye)-direction);
        float weight=fit.y*(1.-smoothstep(.18,.57,parallax));if(weight<.045)discard;
        vec3 col=encode(texture(map,st).rgb);ivec2 pixel=ivec2(gl_FragCoord.xy);vec3 was=texelFetch(prior,pixel,0).rgb;
        vec4 fix=texture(furnitureMask,gl_FragCoord.xy/vec2(textureSize(prior,0)));
        if(fix.a>.5&&exp2(fix.r*12.)-1.<range*1.08+1.2)discard;
        float kind=closeSurface>.5?floor(fract(fit.x+.001)*20.+.5):2.;
        vec4 a=compareOriginal(loc,visibleEye0,physicalSlots.x,kind,was,col),b=compareOriginal(loc,visibleEye1,physicalSlots.y,kind,was,col),c=compareOriginal(loc,visibleEye2,physicalSlots.z,kind,was,col);
        if(closeSurface<.5){
          vec4 srcCamera=nearVP*vec4(cameraPosition,1.),front=nearVP*vec4(loc,1.);
          vec3 sourceEye=vec3(172.333955169,-0.225795797,4.906959999);float travelNear=distance(cameraPosition,sourceEye);
          if(travelNear<17.&&front.w>4.){
            float endDistance=range;float dz=(front.w-srcCamera.w)/max(.001,range);float testRange=range;float nearest=0.,support=0.,stability=999.;
            if(dz>.12)for(int j=0;j<4;j++){
              vec4 candidate=nearVP*vec4(cameraPosition+direction*testRange,1.);
              vec2 pixel=vec2(576.+576.*candidate.x/candidate.w,400.-400.*candidate.y/candidate.w);
              vec2 u=(pixel-vec2(285.,110.))/vec2(589.,279.);if(any(lessThan(u,vec2(.002)))||any(greaterThan(u,vec2(.998)))){support=0.;break;}
              vec4 code=texture(nearDepth,u);if(code.b<.5){support=0.;break;}
              nearest=dot(floor(code.rg*255.+.5),vec2(256.,1.))/32.;
              float nextRange=(nearest-srcCamera.w)/dz;stability=abs(nextRange-testRange);testRange=nextRange;support=code.a;
            }
            if(support>.22&&testRange>4.&&endDistance>testRange*.94-.6&&(travelNear<.7||stability<max(1.,testRange*.035)))discard;
          }
        }
        vec4 votes=a+b+c;float travel=distance(eye,cameraPosition);
        if(max(a.w,max(b.w,c.w))>.50)discard;
        if(closeSurface>.5){
          if(travel>15.||parallax>.12)discard;
          if(travel>2.5&&votes.z>votes.x+.20)discard;
          weight=fit.y*(1.-smoothstep(2.,14.,travel))*(1.-smoothstep(.035,.115,parallax));
          vec4 envelope=texture(sourceExposure,st);
          // A darker replacement has to agree with the unconditioned exposure range in other original cameras.
          float lower=max(max(col.r,col.g),col.b),before=max(max(was.r,was.g),was.b);
          if(lower<before){
            float upper=max(max(envelope.r,envelope.g),envelope.b);
            float demonstrated=max(0.,before-upper-.024)*smoothstep(.64,.95,envelope.a);
            float reduction=clamp(.23*demonstrated/max(.001,before-lower),0.,1.);
            weight*=mix(reduction,1.,smoothstep(.29,.53,lower));
          }
        }else if(calibrated>.5){
          if(abs(fit.x-177.-fineSlot)>.1||travel>8.)discard;
          if(votes.z>votes.x+.40&&travel>1.)discard;
          float discrepancy=dot(abs(was-col),vec3(1./3.));
          weight=smoothstep(.34,.83,fit.y)*(1.-smoothstep(.8,7.5,travel))*smoothstep(.001,.024,discrepancy);
        }else{
          if(votes.x<.65||votes.z>votes.x*.57+.20)discard;
          float gain=votes.y/max(.01,votes.x);weight*=smoothstep(-.006,.028,gain)*smoothstep(.52,1.65,votes.x);
          vec4 clip=fineVP*vec4(loc,1.);float nearby=distance(cameraPosition,fineEye);
          if(clip.w>4.&&nearby<24.){
            vec2 px=vec2(576.+576.*clip.x/clip.w,400.-400.*clip.y/clip.w)-vec2(424.,22.);
            vec2 st0=px/vec2(306.,221.);
            if(all(greaterThan(st0,vec2(.001)))&&all(lessThan(st0,vec2(.999)))){
              vec2 uv0=(vec2(mod(fineSlot,4.),floor(fineSlot/4.))+st0)/vec2(4.,float(textureSize(fineColors,0).y)/221.);
              vec4 ref=texture(fineColors,uv0);vec2 code=texture(fineRanges,uv0).rg;float depth=dot(floor(code*255.+.5),vec2(256.,1.))/24.;
              float fitWeight=smoothstep(.22,.64,ref.a)*(1.-smoothstep(4.,24.,nearby));
              float compatible=1.-smoothstep(.14,.42,abs(depth-clip.w)/max(depth,1.));
              float change=dot(abs(was-ref.rgb)-abs(col-ref.rgb),vec3(1./3.));
              weight*=1.-fitWeight*(1.-compatible*smoothstep(.001,.041,change));
            }
          }
        }
        float h=asin(clamp(direction.z,0.,1.))/1.57079632679;vec3 sky=mix(${adapter.chaseVisibility?gradeSkySource('vec3(140.,185.,218.)'):'vec3(140.,185.,218.)'},${adapter.chaseVisibility?gradeSkySource('vec3(109.,163.,210.)'):'vec3(109.,163.,210.)'},smoothstep(0.,1.,h))/255.;
        if(direction.z>0.&&all(lessThan(abs(was-sky),vec3(.029))))discard;
        if(weight<.035)discard;result=vec4(mix(was,col,.92*weight),1.);}`});
    const mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;mesh.renderOrder=closeSurface?3:(registered?2:1);flowCopies.push({source,mesh});flowScene.add(mesh);
  });
  const original=r.render;
  function render(scene,cam){
    if(scene!==app.scene||cam!==app.ctl.camera||r.getRenderTarget()!==null||!groups.some(g=>g.visible)||
      !app.tiles.group.visible||!scene.background?.isColor||r.getScissorTest()||!r.autoClear)
      {if(scene===app.scene&&cam===app.ctl.camera)contact.restore();return original.call(r,scene,cam);}
    r.getDrawingBufferSize(size);
    if(!frame||!lastSize.equals(size)){
      frame?.dispose();target?.dispose();frame=new THREE.FramebufferTexture(size.x,size.y);
      frame.colorSpace=THREE.NoColorSpace;frame.minFilter=frame.magFilter=THREE.NearestFilter;
      target=new THREE.WebGLRenderTarget(size.x,size.y,{count:2,samples:Math.min(4,r.capabilities.maxSamples),depthBuffer:true,stencilBuffer:false});
      for(const t of target.textures){t.colorSpace=THREE.NoColorSpace;t.minFilter=t.magFilter=THREE.NearestFilter;}
      lastSize.copy(size);uniforms.inputFrame.value=frame;uniforms.photos.value=target.textures[0];uniforms.shapes.value=target.textures[1];
    }
    const state=r.state,g=r.getContext(),bg=scene.background,alpha=r.getClearAlpha(),auto=r.autoClear;
    r.getClearColor(savedColor);displayClear.copy(bg).convertLinearToSRGB();
    const flowVisible=flowGroup.visible;const groundVisible=groundGroup.visible;const sourceVisible=sourceGroup.visible;const revealVisible=revealGroup.visible;const facadeVisible=facadeGroup.visible;const fixtureVisible=fixtureGroup.visible;const wideVisible=wideGroup.visible;const streetVisible=street.visible;const visibility=groups.map(g=>g.visible);const carVisible=app.car.root.visible,drawCar=contact.align();let hasBackdrop=false;
    measuredSignal.beforeFrame(cam,fixtureVisible);
    try{
      if(drawCar)app.car.root.visible=false;
      flowGroup.visible=false;groundGroup.visible=false;sourceGroup.visible=false;revealGroup.visible=false;facadeGroup.visible=false;fixtureGroup.visible=false;wideGroup.visible=false;street.visible=false;for(const g of groups) g.visible=false;scene.background=null;r.autoClear=false;
      state.buffers.color.setMask(true);state.buffers.depth.setMask(true);
      state.buffers.color.setClear(displayClear.r,displayClear.g,displayClear.b,0,false);r.clear(true,true,true);
      hasBackdrop=adapter.chaseVisibility?.dome.visible!==false&&backdrop.update(cam,displayClear);if(hasBackdrop) original.call(r,backdrop.scene,cam);
      original.call(r,scene,cam);r.copyFramebufferToTexture(frame);
      state.buffers.color.setMask(true);g.colorMask(false,false,false,true);
      state.buffers.color.setClear(0,0,0,1,false);g.clear(g.COLOR_BUFFER_BIT);g.colorMask(true,true,true,true);
      for(const {source,mesh,index} of pairs){mesh.visible=visibility[index];mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
      r.setRenderTarget(target);r.setClearColor(0,0);r.clear(true,true,true);original.call(r,model,cam);
      r.setRenderTarget(null);uniforms.clipParams.value.set(cam.projectionMatrix.elements[10],cam.projectionMatrix.elements[14]);
      original.call(r,composite,screenCamera);

      if(hasBackdrop){
        backdrop.composite(frame,size);
        original.call(r,backdrop.overlayScene,screenCamera);
      }
      if(streetVisible){
        r.copyFramebufferToTexture(frame);
        for(const {source,mesh} of intersectionCopies){mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.material.uniforms.baseFrame.value=frame;}
        original.call(r,intersectionScene,cam);
      }
      updatePhotographicVisibility(cam);const cameraWorld=cam.matrixWorld.elements;
      if(wideVisible&&Math.hypot(cameraWorld[12]-172.333955,cameraWorld[13]+.225796,cameraWorld[14]-4.90696)<44.){
        for(const {source,mesh} of wideCopies){mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.material.uniforms.base.value=frame;}
        original.call(r,wideScene,cam);
      }
      if(facadeVisible){
        let near=0,best=Infinity;
        for(let j=0;j<finePoses.length;j++){const e=finePoses[j].eye,d=(e[0]-cameraWorld[12])**2+(e[1]-cameraWorld[13])**2+(e[2]-cameraWorld[14])**2;if(d<best){best=d;near=j;}}
        fineState.value=near;fineEye.fromArray(finePoses[near].eye);fineVP.fromArray(finePoses[near].vp);
        const snapshot=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        const nearbyFixtures=measureFurniture(cam,size);
        for(const {mesh,source} of facadeCopies){mesh.material.uniforms.furnitureMask.value=nearbyFixtures;mesh.material.uniforms.previous.value=snapshot;mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
        original.call(r,facadeScene,cam);
      }
      if(revealVisible&&Math.hypot(cameraWorld[12]-172.333955,cameraWorld[13]+.225796,cameraWorld[14]-4.90696)<32.){
        const prior=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        for(const {mesh,source} of revealCopies){mesh.material.uniforms.prior.value=prior;mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
        original.call(r,revealScene,cam);
      }
      if(sourceVisible && cameraWorld[12]>20. && cameraWorld[12]<266.){
        const prior=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        const mask=facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size);
        let nearest=0,min=Infinity;
        for(let i=0;i<evidenceCameras.centers.length;i++){
          const c=evidenceCameras.centers[i],d=(c[0]-cameraWorld[12])**2+(c[1]-cameraWorld[13])**2+(c[2]-cameraWorld[14])**2;
          if(d<min){min=d;nearest=i;}
        }
        evidenceSlot.value=nearest;evidenceEye.fromArray(evidenceCameras.centers[nearest]);
        for(const {mesh,source} of sourceCopies){
          mesh.material.uniforms.prior.value=prior;mesh.material.uniforms.furnitureMask.value=mask;
          mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;
        }
        original.call(r,sourceScene,cam);
      }
      if(groundVisible){
        const prior=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        const mask=facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size);
        for(const {mesh,source} of groundCopies){mesh.material.uniforms.prior.value=prior;mesh.material.uniforms.furnitureMask.value=mask;mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
        original.call(r,groundScene,cam);
      }
      if(groundVisible){
        streetPhoto.uniforms.previous.value=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        streetPhoto.uniforms.furnitureMask.value=facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size);
        original.call(r,surveyedRoad,cam);
      }
      if(hood.group.visible){
        hood.draw(r,original,cam,copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight),
          facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size));
      }
      if(opening.group.visible && cam.position.x < 34. && cam.position.x > -38.){
        opening.draw(r,original,cam,copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight),
          facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size));
      }
      if(flowVisible){
        const prior=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        const mask=facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size);
        for(const {source,mesh} of flowCopies){mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.material.uniforms.prior.value=prior;mesh.material.uniforms.furnitureMask.value=mask;}
        original.call(r,flowScene,cam);
      }
      // Compare the verified sky against the actual finished street and facade color.
      // Real depth-tested traffic furniture is drawn next and can still occlude the sky.
      if(hasBackdrop){
        const completedFrame=copyFinishedSkyFrame(g,g.drawingBufferWidth,g.drawingBufferHeight);
        backdrop.composite(completedFrame,size,true);
        original.call(r,backdrop.overlayScene,screenCamera);
      }
      if(wallViews&&wallLayer.group.visible)wallViews.draw(original,cam,facadeVisible&&furnitureDepth?furnitureDepth.texture:measureFurniture(cam,size),size);
      if(fixtureVisible){
        for(const {mesh,source} of fixtureCopies){mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;}
        original.call(r,fixtureScene,cam);
      }
      if(groundVisible)measuredSignal.draw(r,original,cam,"road",furnitureDepth?.texture);
      if(facadeVisible)measuredSignal.draw(r,original,cam,"wall",furnitureDepth?.texture);
      if(facadeVisible)measuredSignal.draw(r,original,cam,"detail",furnitureDepth?.texture);
      if(fixtureVisible)measuredSignal.draw(r,original,cam,"signal",furnitureDepth?.texture);
      if(fixtureVisible)measuredSignal.draw(r,original,cam,"sequence",furnitureDepth?.texture);
      if(drawCar){app.car.root.visible=carVisible;contact.finish(r,original,cam);}
    }finally{app.car.root.visible=carVisible;flowGroup.visible=flowVisible;groundGroup.visible=groundVisible;sourceGroup.visible=sourceVisible;revealGroup.visible=revealVisible;facadeGroup.visible=facadeVisible;fixtureGroup.visible=fixtureVisible;wideGroup.visible=wideVisible;street.visible=streetVisible;r.setRenderTarget(null);g.colorMask(true,true,true,true);groups.forEach((g,i)=>g.visible=visibility[i]);scene.background=bg;r.autoClear=auto;r.setClearColor(savedColor,alpha);}
  }
  r.render=render;
  const dispose=adapter.dispose.bind(adapter);adapter.dispose=()=>{if(r.render===render)r.render=original;wallViews?.dispose();
    for(const {mesh} of [...pairs,...intersectionCopies,...wideCopies,...fixtureCopies,...facadeCopies,...revealCopies,...sourceCopies,...groundCopies,...flowCopies])mesh.material.dispose();sourceExposure.dispose();measuredStreetDepth.dispose();measuredSignal.dispose();contact.dispose();opening.dispose();hood.dispose();terrain.dispose();streetPhoto.dispose();surveyTexture.dispose();visibilityMap.dispose();facadeVisibility.dispose();depthProgram.dispose();evidenceMap.dispose();visibleColors.dispose();visibleLabels.dispose();furnitureDepth?.dispose();backgroundReference.dispose();terminalMaterial.dispose();fineImages.dispose();fineRanges.dispose();finishedSkyFrame?.dispose();backdrop.dispose();triangle.dispose();pass.dispose();frame?.dispose();target?.dispose();dispose();};
}

