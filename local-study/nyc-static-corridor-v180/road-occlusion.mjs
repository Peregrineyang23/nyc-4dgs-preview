import * as THREE from 'three';
export async function installRoadOcclusion(adapter,spec,url) {
  const source=await new THREE.TextureLoader().loadAsync(url.href);
  const support=adapter.nativeTexture(source);source.dispose();
  support.flipY=false;support.colorSpace=THREE.NoColorSpace;support.minFilter=support.magFilter=THREE.LinearFilter;support.generateMipmaps=false;support.needsUpdate=true;
  const bank=adapter.entries.get('after-stop-photos').group;let road;
  bank.traverse(o=>{if(o.isMesh&&o.name==='road')road=o;});
  if(!road)throw Error('缺少终点路面补色网格');
  road.material.depthWrite=false;
  const occluder=road.clone(false),mat=road.material.clone();
  occluder.material=mat;mat.depthWrite=true;mat.colorWrite=false;mat.transparent=false;occluder.renderOrder=-4;
  const [x,y,x2,y2]=spec.bounds;
  const barrier="vec3 depthShear(vec3 p){return vec3(p.x,p.y-0.01794520*(p.x-185.),p.z-.0067*(p.x-185.));}\nbool depthBarrier(vec3 hit){vec3 start=depthShear(cameraPosition),dir=depthShear(hit)-start;\nvec3 inv=1./(sign(dir+vec3(.0000001))*max(abs(dir),vec3(.000001)));vec3 u=(vec3(172.4200000,8.6627462,-1.0902000)-start)*inv,v=(vec3(199.2800000,10.2858994,0.0998000)-start)*inv;\nvec3 lo=min(u,v),hi=max(u,v);float entry=max(0.,max(lo.x,max(lo.y,lo.z))),exitT=min(hi.x,min(hi.y,hi.z));return entry<min(1.,exitT);}\n";const before=mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile=(s,r)=>{
    before(s,r);s.uniforms.depthSupport={value:support};s.uniforms.depthExtent={value:[x,y,x2-x,y2-y]};
    s.vertexShader='varying vec3 oldRoadPoint;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\noldRoadPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=barrier+'varying vec3 oldRoadPoint; uniform sampler2D depthSupport; uniform vec4 depthExtent;\n'+s.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
    vec2 uvOld=(oldRoadPoint.xy-depthExtent.xy)/depthExtent.zw;
    if(all(greaterThan(uvOld,vec2(0.)))&&all(lessThan(uvOld,vec2(1.)))&&texture2D(depthSupport,uvOld).r>.5&&!depthBarrier(cameraPosition+10.*(oldRoadPoint-cameraPosition)))discard;`);
  };
  mat.customProgramCacheKey=()=>'surveyed-replacement-road-depth';
  road.parent.add(occluder);
  const dispose=adapter.dispose.bind(adapter);adapter.dispose=()=>{occluder.removeFromParent();mat.dispose();support.dispose();dispose();};
}
