import * as THREE from 'three';
import {GLTFLoader} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/lib/loaders/GLTFLoader.js';
import {readSequence} from './sequence-surface.mjs';

export function lampEmission(model,position){
  const x=position.x-model.center[0],y=position.y-model.center[1],z=position.z-model.center[2];
  const dot=v=>x*v[0]+y*v[1]+z*v[2];
  const a=Math.atan2(dot(model.tangent),dot(model.forward)),angles=model.angles,values=model.values;
  if(a<=angles[0])return values[0];
  for(let j=1;j<angles.length;j++){
    if(a<=angles[j])return THREE.MathUtils.lerp(values[j-1],values[j],(a-angles[j-1])/(angles[j]-angles[j-1]));
  }
  return values.at(-1);
}

export async function measuredStreet(adapter){
  const base=new URL('./survey/',import.meta.url);
  const res=await fetch(new URL('registration.json',base));
  if(!res.ok)throw Error('Street camera calibration HTTP '+res.status);
  const info=await res.json();
  const layered=new URLSearchParams(location.search).has('layers');
  const extended=new URLSearchParams(location.search).has('sequence');
  const passage=new URLSearchParams(location.search).has('passage');
  let charts={};
  if(layered){
    const response=await fetch(new URL('visibility/index.json',base));
    if(!response.ok)throw Error('Foreground visibility charts HTTP '+response.status);
    charts=await response.json();
    const buildings=await fetch(new URL('backdrops/index.json',base));
    if(!buildings.ok)throw Error('Surveyed window surfaces HTTP '+buildings.status);
    info.surfaces.push(...await buildings.json());
    if(extended){
      const measured=await fetch(new URL('sequence/index.json',base));
      if(!measured.ok)throw Error('Signal stereo index HTTP '+measured.status);
      info.surfaces.push(...await measured.json());
      const curb=await fetch(new URL('curb-lips/index.json',base));
      if(!curb.ok)throw Error('Curb survey HTTP '+curb.status);
      info.surfaces.push(...await curb.json());
      if(passage){
        const catalogs=['passage','block-fronts'];
        if(new URLSearchParams(location.search).has('surround'))catalogs.push('mast-surround');
        if(new URLSearchParams(location.search).has('footway'))catalogs.push('truck-footway');
        const query=new URLSearchParams(location.search);
        if(query.has('frontsignal'))catalogs.push(query.has('signalwindows')?'opening-head-v209':query.has('separatedhead')?'opening-head-v207':query.has('visoroptics')?'opening-head-v203':query.has('openingdetail')?'opening-head-v202':'chase-signal');
        if(new URLSearchParams(location.search).has('mastgs'))catalogs.push('mast-assembly');
        if(new URLSearchParams(location.search).has('cornergs'))catalogs.push('corner-ground');
        if(new URLSearchParams(location.search).has('signfaces'))catalogs.push('shop-signs');
        for(const name of catalogs){
          const response=await fetch(new URL(name+'/index.json',base));
          if(!response.ok)throw Error('Measured '+name+' index HTTP '+response.status);
          const surfaces=await response.json();info.surfaces.push(...surfaces);
        }
      }
    }
  }
  const calibrated=new URLSearchParams(location.search).has('crossings');
  const survey=calibrated?adapter.manifest?.scenes.footprint.surveyCalibration:null;
  if(calibrated&&!survey)throw Error('Missing panorama registration');
  const mastMatrix=survey?new THREE.Matrix4().fromArray(survey.mastInverse):new THREE.Matrix4();
  const key=info.track.map(k=>({eye:new THREE.Vector3(...(survey?k.source:k.eye)),source:new THREE.Vector3(...k.source),
    rotation:survey?new THREE.Quaternion():new THREE.Quaternion(...k.rotation)}));
  const fromBaked=new THREE.Matrix4().fromArray(info.trackFromBaked);
  const track=new THREE.Matrix4(),fixtures=new THREE.Matrix4(),inverseFixtures=new THREE.Matrix4();
  const inverseTrack=new THREE.Matrix4();
  const eye=new THREE.Vector3(),source=new THREE.Vector3(),rot=new THREE.Quaternion(),delta=new THREE.Vector3(),relative=new THREE.Vector3();
  const scale=new THREE.Vector3(1,1,1),last=new THREE.Vector3(Infinity,0,0),size=new THREE.Vector2();
  const referenceEye=new THREE.Vector3(),previousRig=new THREE.Vector3(Infinity,0,0);
  let observer=0,pathWeight=0,chase=false;
  function update(p){
    const previousChase=chase;chase=extended&&adapter.app.ctl.mode==='chase';
    if(chase){
      const root=adapter.app.car.root;root.updateWorldMatrix(true,false);
      referenceEye.set(.90,0,1.85).applyMatrix4(root.matrixWorld);
    }else referenceEye.copy(p);
    if(last.equals(p)&&previousRig.equals(referenceEye)&&chase===previousChase)return;
    previousRig.copy(referenceEye);
    last.copy(p);
    let best=Infinity,segment=0,fraction=0;
    for(let j=0;j+1<key.length;j++){
      const a=key[j].eye,b=key[j+1].eye;
      delta.subVectors(b,a);relative.subVectors(referenceEye,a);
      const f=THREE.MathUtils.clamp(relative.dot(delta)/Math.max(1e-9,delta.lengthSq()),0,1);
      const distance=relative.addScaledVector(delta,-f).lengthSq();
      if(distance<best){best=distance;segment=j;fraction=f;}
    }
    const a=key[segment],b=key[segment+1];
    observer=segment+fraction;
    if(nearCenter.distanceToSquared(referenceEye)>.75*.75||Math.abs(nearPhase-observer)>.3||chase!==previousChase)refreshNeighborhood();
    pathWeight=1-THREE.MathUtils.smoothstep(Math.max(Math.sqrt(best),p.distanceTo(referenceEye)),.4,2.);
    eye.lerpVectors(a.eye,b.eye,fraction);source.lerpVectors(a.source,b.source,fraction);
    rot.copy(a.rotation).slerp(b.rotation,fraction);
    track.compose(relative.copy(source).applyQuaternion(rot).negate().add(eye),rot,scale);
    fixtures.multiplyMatrices(track,fromBaked);
    inverseFixtures.copy(fixtures).invert();
  }
  const loader=new GLTFLoader(),realm=adapter.realm;
  async function readMesh(item){
    const loaded=await loader.loadAsync(new URL(item.file,base).href);adapter.check();
    const sourceMesh=loaded.scene.children[0],sourceGeometry=sourceMesh.geometry,g=new THREE.BufferGeometry();
    for(const name of ['position','uv']){
      const a=sourceGeometry.getAttribute(name);
      g.setAttribute(name,new THREE.BufferAttribute(new realm.Float32Array(a.array),a.itemSize));
    }
    g.setIndex(new THREE.BufferAttribute(new realm.Uint32Array(sourceGeometry.index.array),1));
    const image=adapter.nativeTexture(sourceMesh.material.map);image.colorSpace=THREE.NoColorSpace;image.needsUpdate=true;
    sourceMesh.material.map.dispose();sourceMesh.material.dispose();sourceGeometry.dispose();
    return {g,image};
  }
  async function loadSurface(item){
    const {g,image}=item.kind==='sequence'?await readSequence(item,base,adapter):await readMesh(item);
    const pavement=['road','sidewalk','curb','block-pavement'].includes(item.kind)||item.kind.startsWith('route-'),facade=['facade','backdrop','observed-flag','sequence','block-wall','block-fixture'].includes(item.kind);
    const uniforms={image:{value:image},weight:{value:1},furniture:{value:null},useMask:{value:false},resolution:{value:size},
      depthPolicy:{value:pavement?2:facade?1:0}};
    if(item.kind==='curb-lips'||item.kind==='block-pavement')uniforms.depthPolicy.value=3;
    if(item.kind==='corner-ground')uniforms.depthPolicy.value=3;
    if(item.kind==='store-sign-face')uniforms.depthPolicy.value=1;
    const front=item.kind==='chase-signal',housing=front&&item.material==='housing';
    if(housing)uniforms.depthPolicy.value=1;
    if(item.emission)uniforms.emission={value:1};
    const chart=item.aperture||charts[item.file];
    if(chart){
      const raw=await new THREE.TextureLoader().loadAsync(new URL(item.aperture?chart.file:'visibility/'+chart.file,base).href);
      let atlas;
      try{adapter.check();atlas=adapter.nativeTexture(raw)}finally{raw.dispose()}
      atlas.flipY=false;atlas.colorSpace=THREE.NoColorSpace;atlas.generateMipmaps=false;
      atlas.minFilter=atlas.magFilter=THREE.LinearFilter;atlas.needsUpdate=true;
      uniforms.foreground={value:atlas};uniforms.chartRows={value:chart.rows};
      uniforms.phase={value:0};uniforms.protect={value:0};
      uniforms.halfTexel={value:new THREE.Vector2(.5/chart.size[0],.5/chart.size[1])};
    }
    const material=new THREE.ShaderMaterial({uniforms,defines:{...(chart?{FOREGROUND_CHART:1}:{}),...(item.emission?{MEASURED_EMISSION:1}:{})},transparent:true,depthTest:!front||housing,depthWrite:item.kind==='sequence'||housing||item.kind==='mast-assembly',side:THREE.DoubleSide,toneMapped:false,
      vertexShader:`varying vec2 texCoord;varying vec3 world;uniform float depthPolicy;
        void main(){world=(modelMatrix*vec4(position,1.)).xyz;texCoord=uv;
        vec4 clip=projectionMatrix*viewMatrix*vec4(world,1.);
        if(depthPolicy>.5){
          vec3 dir=world-cameraPosition;float d=length(dir);
          float tol=depthPolicy>1.5?min(d*.075,.17*d/max(.45,-dir.z)):min(.45,.10+.012*d);
          if(depthPolicy>2.5)tol=max(tol,d-6.5);
          vec4 depth=projectionMatrix*viewMatrix*vec4(world-normalize(dir)*tol,1.);
          clip.z=clip.w*depth.z/depth.w;
        }
        gl_Position=clip;}`,
      fragmentShader:`varying vec2 texCoord;varying vec3 world;uniform sampler2D image,furniture;uniform float weight;uniform bool useMask;uniform vec2 resolution;
        #ifdef MEASURED_EMISSION
        uniform float emission;
        #endif
        #ifdef FOREGROUND_CHART
        uniform sampler2D foreground;uniform float phase,chartRows,protect;uniform vec2 halfTexel;
        float coverage(float index){
          vec2 uv=clamp(texCoord,halfTexel,1.-halfTexel);
          vec3 mask=texture2D(foreground,vec2(uv.x,(floor(index/3.)+uv.y)/chartRows)).rgb;
          float channel=mod(index,3.);
          return channel<.5?mask.r:(channel<1.5?mask.g:mask.b);
        }
        #endif
        void main(){vec4 c=texture2D(image,texCoord);if(c.a<.65)discard;
        #ifdef MEASURED_EMISSION
        float chroma=min(c.g-c.r,1.5*(c.g-c.b)+.047);
        vec3 unlit=vec3(min(c.r,.16))+vec3(0.,.003,.007);
        c.rgb=clamp(mix(c.rgb,unlit,smoothstep(.018,.118,chroma)*(1.-emission)),0.,1.);
        #endif
        if(useMask){vec4 d=texture2D(furniture,gl_FragCoord.xy/resolution);
        if(d.a>.5 && exp2(d.r*12.)-1.+.35<length(world-cameraPosition))discard;}
        float alpha=weight*smoothstep(.65,.99,c.a);
        #ifdef FOREGROUND_CHART
        float observed=mix(coverage(floor(phase)),coverage(ceil(phase)),fract(phase));
        alpha*=protect<0.?observed:1.-protect*observed;
        #endif
        gl_FragColor=vec4(c.rgb,alpha);}`});
    const mesh=new THREE.Mesh(g,material);mesh.matrixAutoUpdate=false;
    const scene=new THREE.Scene();scene.add(mesh);
    return {mesh,scene,uniforms};
  }
  function drawGroup(item){
    if(['backdrop','observed-flag','sequence','block-wall','block-fixture','mast-surround','chase-signal','mast-assembly','corner-ground','store-sign-face'].includes(item.kind))return item.kind;
    if(item.kind==='facade')return 'wall';
    return ['road','sidewalk','curb','curb-lips','block-pavement'].includes(item.kind)||item.kind.startsWith('route-')?'road':'signal';
  }
  const groups=info.surfaces.map(item=>({item,station:key[item.station],kind:drawGroup(item),
    reviewEye:item.reviewEye?new THREE.Vector3(...item.reviewEye):null}));
  const passageGroups=groups.filter(g=>g.item.passage);
  const nearCenter=new THREE.Vector3(Infinity,0,0),byKind=new Map();
  let nearPhase=-Infinity;
  let closed=false,active=0;const queue=[];
  adapter.surveyPending=0;
  function release(entry){entry.mesh.geometry.dispose();entry.uniforms.image.value.dispose();entry.uniforms.foreground?.value.dispose();entry.mesh.material.dispose();}
  function drawRadius(group){return group.item.fadeDistance?.[1]??(group.item.kind==='mast-assembly'?17:group.item.kind.startsWith('block-')?14:9);}
  function inMeasuredRange(group,margin){
    if(group.reviewEye)return chase&&observer<=1.4+margin;
    if(!['mast-surround','mast-assembly','corner-ground','store-sign-face'].includes(group.item.kind)&&!group.item.footway)return true;
    const limits=group.item.supportStations;
    return observer>=limits[0]-margin && observer<=limits[3]+margin;
  }
  function retained(group){return group.pins>0 || (inMeasuredRange(group,1)&&nearCenter.distanceTo(group.station.eye)<=drawRadius(group)+4);}
  function refreshNeighborhood(){
    nearCenter.copy(referenceEye);nearPhase=observer;byKind.clear();
    for(const group of groups){
      // The extra metre covers camera motion between neighborhood updates.
      if(inMeasuredRange(group,.6)&&nearCenter.distanceTo(group.station.eye)<=drawRadius(group)+1){
        if(!byKind.has(group.kind))byKind.set(group.kind,[]);
        byKind.get(group.kind).push(group);
      }else if(group.entry && !retained(group)){
        release(group.entry);group.entry=null;group.requested=false;
      }
    }
    for(let i=queue.length-1;i>=0;i--){
      if(retained(queue[i]))continue;
      queue[i].requested=false;queue.splice(i,1);adapter.surveyPending--;
    }
  }
  function pump(){
    while(!closed&&queue.length&&active<3){
      const group=queue.shift();active++;
      loadSurface(group.item).then(entry=>{
        if(!closed&&retained(group))group.entry=entry;
        else{release(entry);group.requested=false;}
      })
        .catch(error=>{
          if(!closed&&retained(group)){adapter.surveyError=String(error);console.error(error);}
          else group.requested=false;
        })
        .finally(()=>{active--;if(!closed){adapter.surveyPending--;pump()}});
    }
  }
  function request(group){
    if(!group.requested){group.requested=true;queue.push(group);adapter.surveyPending++;pump()}
  }
  adapter.prepareSurvey=async pos=>{
    update(pos);
    const nearby=groups.filter(g=>inMeasuredRange(g,.35)&&referenceEye.distanceTo(g.station.eye)<drawRadius(g)&&
      (!['backdrop','observed-flag','sequence'].includes(g.kind)||Math.abs(observer-g.item.station)<2));
    for(const group of nearby){group.pins=(group.pins||0)+1;request(group);}
    try{
      while(!closed&&!adapter.surveyError&&nearby.some(g=>!g.entry))await new Promise(resolve=>setTimeout(resolve,25));
      if(closed||adapter.surveyError)throw Error(adapter.surveyError||'Street study detached');
      return nearby.map(g=>g.item.file);
    }finally{
      for(const group of nearby)group.pins--;
      if(!closed)refreshNeighborhood();
    }
  };
  return {update,fixtures,inverseFixtures,referenceEye,oldHeadRows:info.oldHeadRows,draw(renderer,render,cam,kind,mask){
    if(kind==='mast-assembly'&&!adapter.surveyParts.mastassembly)return;
    if(kind==='corner-ground'&&!adapter.surveyParts.corner)return;
    if(kind==='store-sign-face'&&!adapter.surveyParts.shopSigns)return;
    update(cam.position);renderer.getDrawingBufferSize(size);
    if(kind==='chase-signal'){
      const group=byKind.get(kind);
      if(!chase||!adapter.surveyParts.frontsignal||!group?.length||cam.position.distanceTo(group[0].reviewEye)>=1.15)return;
      for(const g of group)if(!g.entry)request(g);
      if(group.some(g=>!g.entry))return;
    }
    let nearestPassage=Infinity;
    if(kind==='sequence'&&adapter.surveyParts.brackets)for(const g of passageGroups){
      if(g.entry)nearestPassage=Math.min(nearestPassage,Math.abs(observer-g.item.station));
    }
    for(const group of byKind.get(kind)||[]){
      if(group.item.kind.startsWith('route-')&&!adapter.surveyParts.curbs)continue;
      if(group.item.kind==='curb-lips'&&(!adapter.surveyParts.curbs||!adapter.surveyParts.lips))continue;
      if(group.item.kind==='block-fixture'&&!adapter.surveyParts.ornaments)continue;
      if(group.item.kind==='mast-surround'&&!adapter.surveyParts.surround)continue;
      if(group.item.footway&&!adapter.surveyParts.footway)continue;
      if(group.reviewEye&&(!chase||!adapter.surveyParts.frontsignal))continue;
      if(['block-wall','block-pavement'].includes(group.item.kind)&&!adapter.surveyParts.block)continue;
      if(group.item.passage&&!adapter.surveyParts.brackets)continue;
      if(group.item.store&&!adapter.surveyParts.stores)continue;
      const dist=referenceEye.distanceTo(group.station.eye);
      const block=group.item.kind.startsWith('block-');
      let weight=block?1-THREE.MathUtils.smoothstep(dist,6,14):1-THREE.MathUtils.smoothstep(dist,2,9);
      if(kind==='backdrop')weight*=Math.max(0,1-Math.abs(observer-group.item.station)/2);
      if(kind==='observed-flag')weight*=pathWeight*Math.max(0,1-Math.abs(observer-group.item.station)/2);
      if(kind==='sequence'){
        const gap=Math.abs(observer-group.item.exposure);
        weight*=pathWeight*(1-THREE.MathUtils.smoothstep(gap,.4,group.item.passage ? .84 : 1.65));
        if(!group.item.passage&&Number.isFinite(nearestPassage))weight*=THREE.MathUtils.smoothstep(nearestPassage,.18,.84);
      }
      if(group.item.aperture)weight*=pathWeight*(1-THREE.MathUtils.smoothstep(Math.abs(observer-group.item.station),block?1.4:.7,block?2.9:2.));
      if(group.item.footway)weight=pathWeight;
      if(kind==='mast-assembly')weight=1-THREE.MathUtils.smoothstep(dist,13,17);
      if(group.item.fadeDistance)weight=1-THREE.MathUtils.smoothstep(dist,...group.item.fadeDistance);
      if(group.reviewEye)weight=1-THREE.MathUtils.smoothstep(cam.position.distanceTo(group.reviewEye),.35,1.15);
      if(group.item.kind==='block-fixture')weight*=pathWeight;
      if(group.item.kind==='mast-surround'&&!group.item.aperture)weight*=pathWeight;
      if(group.item.supportStations){
        const [start,full,fade,end]=group.item.supportStations;
        weight*=THREE.MathUtils.smoothstep(observer,start,full)*(1-THREE.MathUtils.smoothstep(observer,fade,end));
      }
      if(weight<.001)continue;
      if(!group.entry){
        request(group);
        continue;
      }
      const {scene,mesh,uniforms}=group.entry;
      if(uniforms.foreground){
        const support=group.item.aperture;
        if(support){
          const t=support.times;let j=0;while(j<t.length-2&&observer>t[j+1])j++;
          uniforms.phase.value=j+THREE.MathUtils.clamp((observer-t[j])/(t[j+1]-t[j]),0,1);
          uniforms.protect.value=-1;
        }else{
          const chart=charts[group.item.file];
          uniforms.phase.value=THREE.MathUtils.clamp(observer-chart.first,0,chart.last-chart.first);
          uniforms.protect.value=adapter.surveyParts.occlusion?pathWeight:0;
        }
      }
      if(kind==='mast-assembly')mesh.matrix.copy(mastMatrix);
      else mesh.matrix.copy(track);
      if(group.item.emission){
        relative.copy(cam.position).applyMatrix4(inverseTrack.copy(track).invert());
        uniforms.emission.value=lampEmission(group.item.emission,relative);
      }
      mesh.matrixWorldNeedsUpdate=true;
      uniforms.weight.value=weight;uniforms.furniture.value=mask;
      // The pre-roll wall charts already exclude the foreground flag, poles and mast.
      // The old signal in the furniture pass is the housing being replaced here.
      uniforms.useMask.value=!!mask&&!group.reviewEye&&kind!=='mast-assembly';
      render.call(renderer,scene,cam);
    }
  },dispose(){closed=true;queue.length=0;for(const group of groups)if(group.entry)release(group.entry);delete adapter.surveyPending;delete adapter.surveyError;delete adapter.prepareSurvey;}};
}
