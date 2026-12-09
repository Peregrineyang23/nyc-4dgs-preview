export function bindPhotoSupport(adapter, configs, layerId='observed-street-surfaces') {
  const entry=adapter.entries.get(layerId);
  for(const item of configs){
    const target=entry.group.getObjectByName(item.name);
    if(!target)throw Error('Missing photographed surface '+item.name);
    const center=item.center.map(n=>Number(n).toFixed(7)).join(',');
    target.traverse(obj=>{
      if(!obj.isMesh)return;
      for(const mat of (Array.isArray(obj.material)?obj.material:[obj.material])){
        const old=mat.onBeforeCompile.bind(mat);
        mat.onBeforeCompile=shader=>{
          old(shader);
          shader.vertexShader='varying vec3 vPhotoWorld;\n'+shader.vertexShader;
          shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n vPhotoWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
          shader.fragmentShader='varying vec3 vPhotoWorld;\n'+shader.fragmentShader;
          shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
            vec3 sourceRay=vPhotoWorld-vec3(${center});vec3 liveRay=vPhotoWorld-cameraPosition;
            if(dot(normalize(sourceRay),normalize(liveRay))<0.67 || length(liveRay)>2.25*length(sourceRay)+6.0)discard;`);
        };
        mat.customProgramCacheKey=()=>item.name+'-photo-support-v1';mat.needsUpdate=true;
      }
    });
  }
}
