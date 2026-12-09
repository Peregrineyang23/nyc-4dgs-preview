export function installCornerRoad(adapter, spec, photoDistance) {
  const group = adapter.entries.get('corner-road-survey').group;
  let surface;
  group.traverse(node => { if (node.isMesh) surface = node; });
  const barrierTest="vec3 cornerShear(vec3 p){return vec3(p.x,p.y-0.01794520*(p.x-185.),p.z-.0067*(p.x-185.));}\nbool cornerBehindBarrier(vec3 hit){vec3 start=cornerShear(cameraPosition),dir=cornerShear(hit)-start;\nvec3 inv=1./(sign(dir+vec3(.0000001))*max(abs(dir),vec3(.000001)));vec3 u=(vec3(172.4200000,8.6627462,-1.0902000)-start)*inv,v=(vec3(199.2800000,10.2858994,0.0998000)-start)*inv;\nvec3 lo=min(u,v),hi=max(u,v);float entry=max(0.,max(lo.x,max(lo.y,lo.z))),exitT=min(hi.x,min(hi.y,hi.z));return entry<min(1.,exitT);}\n";
  const uniforms = {
    cornerRoadMap: {value:surface.material.map},
    cornerPlane:{value:spec.plane}, cornerExtent:{value:[...spec.origin,...spec.size]},
    cornerRoadWeight:{value:0}
  };
  function influence(camera) {
    if (!group.visible) return 0;
    if (!adapter.app.tiles.group.visible) return 1;
    const d=photoDistance(camera.matrixWorld.elements);
    return .15+.85*Math.max(0,Math.min(1,(d-.5)/2.6));
  }
  for (const id of ['road-route-v3','intersection-road','road-near-extension','terminal-road-continuation','street-bed']) {
    const entry=adapter.entries.get(id);
    if (!entry) continue;
    entry.group.traverse(mesh=>{
      if (!mesh.isMesh) return;
      const before=mesh.onBeforeRender.bind(mesh);
      mesh.onBeforeRender=(renderer,scene,camera,...rest)=>{
        before(renderer,scene,camera,...rest);
        uniforms.cornerRoadWeight.value=influence(camera);
      };
      for (const mat of [].concat(mesh.material)) {
        const compile=mat.onBeforeCompile.bind(mat), key=mat.customProgramCacheKey();
        mat.onBeforeCompile=(shader,renderer)=>{
          compile(shader,renderer);Object.assign(shader.uniforms,uniforms);
          shader.vertexShader='varying vec3 cornerWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ncornerWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
          const code=[
            '#include <map_fragment>', 'vec3 delta=cornerWorld-cameraPosition;',
            'float denom=delta.z-dot(cornerPlane.xy,delta.xy);',
            'if(denom<-.3 && cornerRoadWeight>.01){',
            'float travel=(cornerPlane.z+dot(cornerPlane.xy,cameraPosition.xy)-cameraPosition.z)/denom;',
            'vec3 p=cameraPosition+travel*delta;',
            'vec2 uv=(p.xy-cornerExtent.xy)/cornerExtent.zw;',
            'if(travel>.45 && travel<1.8 && !cornerBehindBarrier(p) && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))){',
            'vec4 photo=texture2D(cornerRoadMap,uv); diffuseColor.rgb=mix(diffuseColor.rgb,photo.rgb,photo.a*cornerRoadWeight*.96);}}'
          ].join('\n');
          shader.fragmentShader=barrierTest+'varying vec3 cornerWorld; uniform sampler2D cornerRoadMap; uniform vec3 cornerPlane; uniform vec4 cornerExtent; uniform float cornerRoadWeight;\n'+shader.fragmentShader.replace('#include <map_fragment>',code);
        };
        mat.customProgramCacheKey=()=>key+'-corner-road';mat.needsUpdate=true;
      }
    });
  }
  surface.material.depthWrite=false;surface.renderOrder=-5;
  surface.onBeforeRender=()=>{surface.material.colorWrite=!adapter.app.tiles.group.visible;};
  const detail=surface.clone(false);
  detail.material=surface.material.clone();detail.material.transparent=true;detail.material.alphaTest=.008;
  const previous=detail.material.onBeforeCompile.bind(detail.material);
  detail.material.onBeforeCompile=(shader,renderer)=>{
    previous(shader,renderer);
    shader.vertexShader='varying vec3 cornerFragment;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ncornerFragment=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=barrierTest+'varying vec3 cornerFragment;\n'+shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nif(cornerBehindBarrier(cornerFragment))discard;');
  };
  detail.material.customProgramCacheKey=()=>'corner-road-foreground-test';
  detail.material.depthWrite=false;detail.material.depthTest=true;detail.renderOrder=59;
  detail.onBeforeRender=(_r,_s,c)=>{detail.material.opacity=adapter.app.tiles.group.visible ? .93*influence(c) : 0;};
  group.add(detail);adapter.root.attach(detail);
  const dispose=adapter.dispose.bind(adapter);adapter.dispose=()=>{detail.removeFromParent();detail.material.dispose();dispose();};
}

