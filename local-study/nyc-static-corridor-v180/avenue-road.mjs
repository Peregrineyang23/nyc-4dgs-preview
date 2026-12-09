import * as THREE from 'three';

export async function installAvenue(adapter, spec, source, photoDistance) {
  const avenue = adapter.entries.get('avenue-pavement').group;
  const originals = [];
  avenue.traverse(mesh => { if (mesh.isMesh) originals.push(mesh); });
  if (originals.length !== 1) throw Error('缺少路口实测网格');
  const mesh = originals[0];
  const color = mesh.material.map;
  const loaded = await new THREE.TextureLoader().loadAsync(source.href);
  const height = adapter.nativeTexture(loaded);
  loaded.dispose();
  height.flipY=false; height.colorSpace=THREE.NoColorSpace;
  height.magFilter=height.minFilter=THREE.LinearFilter;
  height.generateMipmaps=false; height.needsUpdate=true;
  const [x0,y0,x1,y1]=spec.bounds;
  const barrierTest="vec3 avenueShear(vec3 p){return vec3(p.x,p.y-0.01794520*(p.x-185.),p.z-.0067*(p.x-185.));}\nbool avenueBlocked(vec3 hit){vec3 start=avenueShear(cameraPosition),dir=avenueShear(hit)-start;\nvec3 inv=1./(sign(dir+vec3(.0000001))*max(abs(dir),vec3(.000001)));vec3 u=(vec3(172.4200000,8.6627462,-1.0902000)-start)*inv,v=(vec3(199.2800000,10.2858994,0.0998000)-start)*inv;\nvec3 lo=min(u,v),hi=max(u,v);float entry=max(0.,max(lo.x,max(lo.y,lo.z))),exitT=min(hi.x,min(hi.y,hi.z));return entry<min(1.,exitT);}\n";
  const uniforms={avenueInfluence:{value:1},avenueColor:{value:color},avenueHeight:{value:height},
    avenueExtent:{value:[x0,y0,x1-x0,y1-y0]},avenueShow:{get value(){return avenue.visible?1:0;}}};
  for (const id of ['road-route-v3','intersection-road','road-near-extension','street-bed','terminal-road-continuation']) {
    const entry=adapter.entries.get(id); if(!entry) continue;
    entry.group.traverse(o=>{
      if (!o.isMesh) return;
      const onBefore=o.onBeforeRender.bind(o);
      o.onBeforeRender=(renderer,scene,camera,...args)=>{
        onBefore(renderer,scene,camera,...args);
        const t=Math.max(0,Math.min(1,(photoDistance(camera.matrixWorld.elements)-.45)/2.55));
        uniforms.avenueInfluence.value=adapter.app.tiles.group.visible ? .22+.78*t : 1;
      };
      for (const mat of [].concat(o.material)) {
        const previous=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey();
        mat.onBeforeCompile=(shader,r)=>{
          previous(shader,r);Object.assign(shader.uniforms,uniforms);
          shader.vertexShader='varying vec3 avenueWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\navenueWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
          shader.fragmentShader=barrierTest+`varying vec3 avenueWorld;
uniform vec4 avenueExtent;
uniform sampler2D avenueColor,avenueHeight;
uniform float avenueShow,avenueInfluence;
vec2 avenueUV(vec2 p){return (p-avenueExtent.xy)/avenueExtent.zw;}
float avenueSurfaceZ(vec2 p){vec2 v=texture2D(avenueHeight,avenueUV(p)).rg;return -4.+5.*dot(v,vec2(65280.,255.))/65535.;}
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
{
vec3 dir=avenueWorld-cameraPosition;
vec2 p=avenueWorld.xy;
vec2 start=avenueUV(p);
if(avenueShow>.5 && dir.z<-.35 && all(greaterThan(start,vec2(-.07))) && all(lessThan(start,vec2(1.07)))){
  for(int i=0;i<3;i++)p=cameraPosition.xy+dir.xy*(avenueSurfaceZ(p)-cameraPosition.z)/dir.z;
  vec2 uv=avenueUV(p);
  if(!avenueBlocked(vec3(p,avenueSurfaceZ(p))) && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))){
    vec4 observed=texture2D(avenueColor,uv);
    diffuseColor.rgb=mix(diffuseColor.rgb,observed.rgb,.92*observed.a*avenueInfluence);
  }
}}`);
        };
        mat.customProgramCacheKey=()=>key+'-measured-avenue';mat.needsUpdate=true;
      }
    });
  }
  mesh.material.depthWrite=false; mesh.renderOrder=-4;
  mesh.onBeforeRender=()=>{mesh.material.colorWrite=!adapter.app.tiles.group.visible;};
  const detail=mesh.clone(false);
  detail.material=mesh.material.clone();detail.material.transparent=true;detail.material.depthWrite=false;
  detail.material.depthTest=true;detail.material.alphaTest=.006;detail.renderOrder=60;
  detail.material.onBeforeCompile=(shader)=>{
    shader.vertexShader='varying vec3 measuredRoadPoint;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nmeasuredRoadPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=barrierTest+'varying vec3 measuredRoadPoint;\n'+shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nif(avenueBlocked(measuredRoadPoint))discard;');
  };
  detail.material.customProgramCacheKey=()=>'avenue-pavement-depth';
  detail.onBeforeRender=(_r,_s,camera)=>{
    const t=Math.max(0,Math.min(1,(photoDistance(camera.matrixWorld.elements)-.45)/2.55));
    detail.material.opacity=avenue.visible&&adapter.app.tiles.group.visible ? .28+.72*t : 0;
  };
  avenue.add(detail);adapter.root.attach(detail);
  const dispose=adapter.dispose.bind(adapter);
  adapter.dispose=()=>{detail.removeFromParent();detail.material.dispose();height.dispose();dispose();};
}

