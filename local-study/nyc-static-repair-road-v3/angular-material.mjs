import * as THREE from 'three';

export const angularDeclarations = `
varying vec3 vObservedWorld;
uniform sampler2D observed0;
uniform sampler2D observed1;
uniform sampler2D observed2;
uniform vec3 observedCamera0;
uniform vec3 observedCamera1;
uniform vec3 observedCamera2;
uniform vec3 observedNormal;
uniform float observedSharpness;
uniform float observedEnabled;
`;
export const angularMapFragment = `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  if (observedEnabled > 0.5) {
    vec3 v = normalize(cameraPosition - vObservedWorld);
    vec3 s0 = normalize(observedCamera0 - vObservedWorld);
    vec3 s1 = normalize(observedCamera1 - vObservedWorld);
    vec3 s2 = normalize(observedCamera2 - vObservedWorld);
    vec3 similarity = vec3(dot(v,s0), dot(v,s1), dot(v,s2));
    float best = max(similarity.x, max(similarity.y, similarity.z));
    vec3 facing = smoothstep(vec3(0.02), vec3(0.10), vec3(dot(observedNormal,s0),dot(observedNormal,s1),dot(observedNormal,s2)));
    vec4 c0 = texture2D(observed0, vMapUv);
    vec4 c1 = texture2D(observed1, vMapUv);
    vec4 c2 = texture2D(observed2, vMapUv);
    vec3 weight = exp(observedSharpness*(similarity-vec3(best))) * facing * vec3(c0.a,c1.a,c2.a);
    float total = weight.x + weight.y + weight.z;
    if (total > 0.000001) sampledDiffuseColor.rgb = (weight.x*c0.rgb + weight.y*c1.rgb + weight.z*c2.rgb)/total;
    // Same static L alpha remains authoritative: no blended-opacity wall,
    // no added coverage, and no change to depth or geometry.
  }
  diffuseColor *= sampledDiffuseColor;
#endif
`;

export function patchShader(shader, uniforms) {
  for (const [text, token] of [[shader.vertexShader,'#include <project_vertex>'],[shader.fragmentShader,'#include <map_fragment>']])
    if (!text.includes(token)) throw Error('Native Three shader layout differs; refusing unverified patch');
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader='varying vec3 vObservedWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvObservedWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
  shader.fragmentShader=angularDeclarations+shader.fragmentShader.replace('#include <map_fragment>',angularMapFragment);
}

export async function installAngularAppearance(adapter, entry, spec, baseURL) {
  adapter.check();
  const nativeVector=adapter.app.ctl.camera.position.constructor;
  const textures=[];
  try {
    for(const source of spec.sources){
      const parsed=await new THREE.TextureLoader().loadAsync(new URL(source.atlas,baseURL).href);
      adapter.check();parsed.flipY=false;parsed.colorSpace=THREE.SRGBColorSpace;
      parsed.wrapS=parsed.wrapT=THREE.ClampToEdgeWrapping;
      const texture=adapter.nativeTexture(parsed);parsed.dispose();textures.push(texture);
    }
    if(textures.length!==3)throw Error('Exactly three observed source layers required');
    const uniforms={observedEnabled:{value:0},observedSharpness:{value:spec.sharpness},observedNormal:{value:new nativeVector().fromArray(spec.normal_display)}};
    spec.sources.forEach((s,i)=>{uniforms['observed'+i]={value:textures[i]};uniforms['observedCamera'+i]={value:new nativeVector().fromArray(s.camera_center_vogel_display)};});
    const materials=[];
    entry.group.traverse(o=>{
      if(!o.isMesh)return;
      if(o.isInstancedMesh||o.isSkinnedMesh)throw Error('Only the frozen ordinary mesh is supported');
      for(const material of Array.isArray(o.material)?o.material:[o.material]){
        if(!material.isMeshBasicMaterial||material.transparent||material.side!==THREE.FrontSide||!material.map||typeof material.onBeforeCompile!=='function')throw Error('Unexpected native cutout basic material');
        material.onBeforeCompile=shader=>{patchShader(shader,uniforms);material.userData.angularCompiled=true;};
        material.customProgramCacheKey=()=> 'fifth-observed-angular-v1-fixed-geometry';
        material.needsUpdate=true;materials.push(material);
      }
    });
    let mode='off';
    return {
      setMode(next){adapter.check();if(!['off','static','angular'].includes(next))throw Error('Unknown appearance');uniforms.observedEnabled.value=next==='angular'?1:0;entry.group.visible=next!=='off';mode=next;return this.snapshot();},
      snapshot(){return {mode,source_indices:spec.sources.map(s=>s.index),sharpness:uniforms.observedSharpness.value,compiled:materials.every(m=>m.userData.angularCompiled===true),same_fixed_geometry:true,alpha:'unchanged static L alpha; native cutout depth',colour:'hardware sRGB decode, linear weighted RGB, native output encoding',source_texture_ids:textures.map(t=>t.id)};},
      dispose(){textures.forEach(t=>t.dispose());}
    };
  } catch(error){textures.forEach(t=>t.dispose());throw error;}
}

// CPU mirror for continuity/invalid-source checks; not a rendered-image claim.
export function weightsAt(point,view,positions,normal,sharpness=48,coverage=[1,1,1]){
  const dir=p=>{const d=p.map((x,i)=>x-point[i]),l=Math.hypot(...d);return d.map(x=>x/l);};
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),smooth=x=>{const t=Math.max(0,Math.min(1,(x-.02)/.08));return t*t*(3-2*t);};
  const v=dir(view),sources=positions.map(dir),sim=sources.map(s=>dot(v,s)),best=Math.max(...sim);
  const raw=sim.map((x,i)=>Math.exp(sharpness*(x-best))*smooth(dot(normal,sources[i]))*coverage[i]),total=raw.reduce((a,b)=>a+b,0);
  return total>1e-6?raw.map(x=>x/total):[0,0,0];
}
