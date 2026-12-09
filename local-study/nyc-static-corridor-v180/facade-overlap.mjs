import * as THREE from 'three';
export async function correctFacadeOverlap(adapter,geom,photoDistance){
  const source=await new THREE.TextureLoader().loadAsync(new URL('./facade-overlap-depth.png',import.meta.url).href);
  let depth;try{adapter.check();depth=adapter.nativeTexture(source);}finally{source.dispose();}
  depth.flipY=false;depth.colorSpace=THREE.NoColorSpace;depth.minFilter=depth.magFilter=THREE.LinearFilter;depth.generateMipmaps=false;depth.needsUpdate=true;
  const wall=adapter.entries.get('terminal-facade-detail').group, measured=adapter.entries.get('avenue-window-planes').group;
  const uniforms={surveyOverlap:{value:depth},surveyEye:{value:geom.eye},surveyR:{value:geom.right},surveyU:{value:geom.up},surveyF:{value:geom.forward},surveyLens:{value:geom.focal},surveyActive:{value:0}};
  const functions=`
  varying vec3 oldFacadeWorld;
  uniform sampler2D surveyOverlap;
  uniform vec3 surveyEye,surveyR,surveyU,surveyF;
  uniform vec2 surveyLens;
  uniform float surveyActive;
  vec2 overlapUV(vec3 d){
    float z=max(.01,dot(d,surveyF));
    return (vec2(576.*(1.+surveyLens.x*dot(d,surveyR)/z),400.*(1.-surveyLens.y*dot(d,surveyU)/z))-vec2(308.,28.))/vec2(540.,232.);
  }
  bool overlapsSurveyedWall(){
    if(surveyActive<.002)return false;
    vec3 d=normalize(oldFacadeWorld-cameraPosition),rel=cameraPosition-surveyEye;float aim=dot(d,surveyF);
    if(aim<.62)return false;
    vec2 uv=overlapUV(oldFacadeWorld-surveyEye);float shift=0.;float z=0.;
    for(int i=0;i<3;i++){
      if(any(lessThan(uv,vec2(.001)))||any(greaterThan(uv,vec2(.999))))return false;
      vec2 packedZ=texture2D(surveyOverlap,uv).rg;
      z=20.+900.*dot(packedZ,vec2(256.,1.))/257.;
      vec2 next=overlapUV(rel+d*((z-dot(rel,surveyF))/aim));shift=length((next-uv)*vec2(540.,232.));uv=next;
    }
    if(shift>1.8 || any(lessThan(uv,vec2(.001)))||any(greaterThan(uv,vec2(.999))))return false;
    float oldZ=dot(oldFacadeWorld-surveyEye,surveyF);if(oldZ<.60*z||oldZ>1.62*z)return false;
    return texture2D(surveyOverlap,uv).b*surveyActive>.46;
  }`;
  wall.traverse(obj=>{
    if(!obj.isMesh)return;
    const call=obj.onBeforeRender.bind(obj);obj.onBeforeRender=(renderer,scene,camera,...rest)=>{
      call(renderer,scene,camera,...rest);
      const e=camera.matrixWorld.elements,dist=Math.hypot((e[12]-geom.eye[0])/30,(e[13]-geom.eye[1])/7,(e[14]-geom.eye[2])/4);
      const near=Math.max(0,1-dist),away=Math.max(0,Math.min(1,(photoDistance(e)-.60)/2.5));
      uniforms.surveyActive.value=measured.visible&&adapter.app.tiles.group.visible?near*near*(3-2*near)*away:0;
    };
    for(const mat of [].concat(obj.material)){
      const before=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey();
      mat.onBeforeCompile=(s,r)=>{before(s,r);Object.assign(s.uniforms,uniforms);
        s.vertexShader='varying vec3 oldFacadeWorld;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\noldFacadeWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
        s.fragmentShader=functions+'\n'+s.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(overlapsSurveyedWall())discard;');
      };mat.customProgramCacheKey=()=>key+'-surveyed-facade-overlap';mat.needsUpdate=true;
    }
  });
  const previous=adapter.dispose.bind(adapter);adapter.dispose=()=>{depth.dispose();previous();};
}
