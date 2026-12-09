import * as THREE from 'three';

export function hoodSurface(adapter,id='hood-road-observations') {
  const opening=id==='opening-road-observations';
  const group=adapter.entries.get(id).group;
  const scene=new THREE.Scene();
  let source, mesh;
  group.traverse(object=>{if(object.isMesh)source=object});
  if(opening)source.onBeforeRender=()=>{
    source.material.colorWrite=source.material.depthWrite=!adapter.app.tiles.group.visible;
  };
  const material=new THREE.ShaderMaterial({
    glslVersion:THREE.GLSL3,side:THREE.DoubleSide,toneMapped:false,depthTest:true,depthWrite:false,
    uniforms:{road:{value:source.material.map},prior:{value:null},fixtures:{value:null},opening:{value:opening}},
    vertexShader:`varying vec2 tc; varying vec3 pos;
      void main(){tc=uv; vec4 world=modelMatrix*vec4(position,1.);pos=world.xyz;
      vec4 clip=projectionMatrix*viewMatrix*world;
      // The measured and legacy road surfaces have different vertical uncertainty.
      // Project at the measured position; allow a bounded depth tolerance for pavement.
      vec3 ray=world.xyz-cameraPosition;float d=length(ray);
      float tol=min(d*.16,.35*d/max(.3,-ray.z));
      vec4 depth=projectionMatrix*viewMatrix*vec4(world.xyz-normalize(ray)*tol,1.);
      clip.z=clip.w*(depth.z/depth.w);gl_Position=clip;}`,
    fragmentShader:`varying vec2 tc;varying vec3 pos;
      uniform sampler2D road,prior,fixtures;uniform bool opening;out vec4 result;
      vec3 encode(vec3 v){return mix(12.92*v,1.055*pow(max(v,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),v));}
      void main(){vec4 rgba=texture(road,tc);if(rgba.a<.48)discard;
      vec3 ray=pos-cameraPosition;float d=length(ray);
      float w=smoothstep(3.,4.5,d)*(1.-smoothstep(22.,36.,d))*smoothstep(.045,.1,-ray.z/d);
      vec2 uv=gl_FragCoord.xy/vec2(textureSize(prior,0));
      vec4 f=texture(fixtures,uv);if(f.a>.5&&exp2(f.r*12.)-1.<d*1.06+.5)discard;
      float ends=opening?min(min(pos.x+2.,25.-pos.x),7.-abs(pos.y)):max(min(pos.x-37.,83.-pos.x),min(pos.x-106.,215.-pos.x));
      w*=smoothstep(0.,2.,ends);if(w<.01)discard;
      vec3 old=texelFetch(prior,ivec2(gl_FragCoord.xy),0).rgb;
      if(opening)w*=1.-smoothstep(8.8,10.3,pos.x);
      if(rgba.a<.97)w*=1.-smoothstep(.07,.18,max(max(old.r,old.g),old.b));
      result=vec4(mix(old,encode(rgba.rgb),.96*w),1.);}`
  });
  mesh=new THREE.Mesh(source.geometry,material);mesh.matrixAutoUpdate=false;scene.add(mesh);
  return {group,draw(renderer,render,cam,prior,mask){
    material.uniforms.prior.value=prior;material.uniforms.fixtures.value=mask;
    mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;render.call(renderer,scene,cam);
  },dispose(){material.dispose()}};
}
