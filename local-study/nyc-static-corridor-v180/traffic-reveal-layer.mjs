export async function installTrafficBackground(adapter,group,url){
  const THREE=await import('/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/lib/three.module.js');
  const source=await new THREE.TextureLoader().loadAsync(url.href);
  const tex=adapter.nativeTexture(source);
  source.dispose();
  tex.flipY=false;tex.colorSpace=THREE.NoColorSpace;tex.generateMipmaps=false;
  tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;
  const meshes=[];group.traverse(mesh=>{if(mesh.isMesh)meshes.push(mesh)});
  const copies=[];
  for(const original of meshes){
    original.renderOrder=-4;original.material.depthWrite=false;
    const detail=original.clone(false),material=original.material.clone();
    detail.material=material;material.transparent=true;material.depthWrite=false;
    material.depthTest=true;material.alphaTest=.004;detail.renderOrder=53;
    const uniform={get value(){return group.visible && adapter.app.tiles.group.visible ? .90 : 0.;}};
    material.onBeforeCompile=function(shader){
      shader.uniforms.trafficVolume={value:tex};shader.uniforms.trafficBlend=uniform;
      shader.vertexShader='varying vec3 trafficWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ntrafficWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader=`uniform sampler2D trafficVolume;
uniform float trafficBlend;varying vec3 trafficWorld;
float coverage(vec3 p){
  vec3 v=(p-vec3(-20.,-17.6,-2.4))/.40-vec3(.5);
  if(any(lessThan(v,vec3(0.))) || any(greaterThan(v,vec3(529.,87.,21.))))return 0.;
  float z=floor(v.z),f=v.z-z;
  vec2 s=vec2((v.x+.5)/530.,(z*88.+v.y+.5)/1936.);
  return mix(texture2D(trafficVolume,s).r,texture2D(trafficVolume,vec2(s.x,min(s.y+88./1936.,1.))).r,f);
}
float foreground(vec3 eye,vec3 end){
  vec3 vec=end-eye;float dist=length(vec);vec3 dir=vec/max(dist,.01);
  vec3 inv=1./mix(vec3(.00005),dir,step(vec3(.00005),abs(dir)));
  vec3 a=(vec3(-20.,-17.6,-2.4)-eye)*inv,b=(vec3(192.,17.6,6.4)-eye)*inv;
  vec3 lo=min(a,b),hi=max(a,b);
  float start=max(.22,max(lo.x,max(lo.y,lo.z))),stop=min(dist-.45,min(hi.x,min(hi.y,hi.z)));
  if(stop<=start)return 0.;
  float stepSize=max(.48,(stop-start)/80.),total=0.;
  for(int i=0;i<80;i++){
    float t=start+(float(i)+.5)*stepSize;
    if(t>=stop||total>4.)break;
    total+=coverage(eye+dir*t)*stepSize;
  }
  return 1.-exp(-1.3*max(0.,total-.12));
}
`+shader.fragmentShader.replace('#include <alphatest_fragment>',`diffuseColor.a*=trafficBlend*foreground(cameraPosition,trafficWorld);
#include <alphatest_fragment>`);
    };
    original.parent.add(detail);adapter.root.attach(detail);copies.push(detail);
  }
  return ()=>{for(const item of copies){item.removeFromParent();item.material.dispose();}tex.dispose();};
}
