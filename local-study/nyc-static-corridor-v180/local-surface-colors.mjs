import * as THREE from 'three';
export async function makeSurveyTexture(adapter){
  const source=await new THREE.TextureLoader().loadAsync(new URL('./local-surface-colors.png',import.meta.url).href);
  let tex;
  try{adapter.check();tex=adapter.nativeTexture(source);}finally{source.dispose();}
  tex.flipY=false;tex.generateMipmaps=false;tex.magFilter=tex.minFilter=THREE.LinearFilter;
  const previous=adapter.dispose.bind(adapter);adapter.dispose=()=>{tex.dispose();previous();};
  return mat=>{
    tex.colorSpace=mat.map.colorSpace;tex.needsUpdate=true;
    const earlier=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey();
    mat.onBeforeCompile=(shader,renderer)=>{
      earlier(shader,renderer);shader.uniforms.realSurveyColors={value:tex};
      shader.fragmentShader='uniform sampler2D realSurveyColors;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
#ifdef USE_MAP
vec4 observedMap=texture2D(map,vMapUv);
vec4 newColor=texture2D(realSurveyColors,vMapUv);
diffuseColor*=vec4(mix(observedMap.rgb,newColor.rgb,newColor.a),observedMap.a);
#endif
`);
    };
    mat.customProgramCacheKey=()=>key+'-calibrated-window-photo';mat.needsUpdate=true;
  };
}
