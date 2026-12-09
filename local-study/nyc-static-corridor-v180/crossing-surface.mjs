import * as THREE from 'three';

export async function installCrossing(adapter, spec, source, photoDistance) {
  const crossing = adapter.entries.get('measured-crosswalks').group;
  const originals = [];
  crossing.traverse(mesh => { if (mesh.isMesh) originals.push(mesh); });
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
  const uniforms={crossingInfluence:{value:1},crossingColor:{value:color},crossingHeight:{value:height},
    crossingExtent:{value:[x0,y0,x1-x0,y1-y0]},crossingShow:{get value(){return crossing.visible?1:0;}}};
  for (const id of ['road-route-v3','intersection-road','road-near-extension','street-bed']) {
    const entry=adapter.entries.get(id); if(!entry) continue;
    entry.group.traverse(o=>{
      if (!o.isMesh) return;
      const onBefore=o.onBeforeRender.bind(o);
      o.onBeforeRender=(renderer,scene,camera,...args)=>{
        onBefore(renderer,scene,camera,...args);
        const t=Math.max(0,Math.min(1,(photoDistance(camera.matrixWorld.elements)-.45)/2.55));
        uniforms.crossingInfluence.value=adapter.app.tiles.group.visible ? .22+.78*t : 1;
      };
      for (const mat of [].concat(o.material)) {
        const previous=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey();
        mat.onBeforeCompile=(shader,r)=>{
          previous(shader,r);Object.assign(shader.uniforms,uniforms);
          shader.vertexShader='varying vec3 crossingWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ncrossingWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
          shader.fragmentShader=`varying vec3 crossingWorld;
uniform vec4 crossingExtent;
uniform sampler2D crossingColor,crossingHeight;
uniform float crossingShow,crossingInfluence;
vec2 crossingUV(vec2 p){return (p-crossingExtent.xy)/crossingExtent.zw;}
float roadHeight(vec2 p){vec2 v=texture2D(crossingHeight,crossingUV(p)).rg;return -4.+5.*dot(v,vec2(65280.,255.))/65535.;}
`+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
vec3 dir=crossingWorld-cameraPosition;
vec2 p=crossingWorld.xy;
vec2 start=crossingUV(p);
if(crossingShow>.5 && dir.z<-.35 && all(greaterThan(start,vec2(-.07))) && all(lessThan(start,vec2(1.07)))){
  for(int i=0;i<3;i++)p=cameraPosition.xy+dir.xy*(roadHeight(p)-cameraPosition.z)/dir.z;
  vec2 uv=crossingUV(p);
  if(all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))){
    vec4 observed=texture2D(crossingColor,uv);
    diffuseColor.rgb=mix(diffuseColor.rgb,observed.rgb,.92*observed.a*crossingInfluence);
  }
}`);
        };
        mat.customProgramCacheKey=()=>key+'-measured-crossing';mat.needsUpdate=true;
      }
    });
  }
  mesh.material.depthWrite=false; mesh.renderOrder=-4;
  mesh.onBeforeRender=()=>{mesh.material.colorWrite=!adapter.app.tiles.group.visible;};
  const detail=mesh.clone(false);
  detail.material=mesh.material.clone();detail.material.transparent=true;detail.material.depthWrite=false;
  detail.material.depthTest=true;detail.material.alphaTest=.006;detail.renderOrder=59;
  detail.onBeforeRender=(_r,_s,camera)=>{
    const t=Math.max(0,Math.min(1,(photoDistance(camera.matrixWorld.elements)-.45)/2.55));
    detail.material.opacity=crossing.visible&&adapter.app.tiles.group.visible ? .28+.62*t : 0;
  };
  crossing.add(detail);adapter.root.attach(detail);
  const dispose=adapter.dispose.bind(adapter);
  adapter.dispose=()=>{detail.removeFromParent();detail.material.dispose();height.dispose();dispose();};
}

