import * as THREE from 'three';

const vertex=`attribute vec3 centerCode,axisU,axisV;attribute vec4 rgbKind;
uniform vec3 boundsMin,boundsExtent;uniform vec2 viewport;
varying vec2 ellipse;varying vec3 observed;varying float category,range;
void main(){
 vec3 center=boundsMin+centerCode*boundsExtent;
 vec4 mv=viewMatrix*vec4(center,1.);float z=-mv.z;range=z;category=rgbKind.a;observed=rgbKind.rgb;
 if(z<.4){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec3 u=mat3(viewMatrix)*(axisU*.0001),v=mat3(viewMatrix)*(axisV*.0001);
 vec2 focal=.5*viewport*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
 vec2 a=focal/z*(u.xy+mv.xy*u.z/z),b=focal/z*(v.xy+mv.xy*v.z/z);
 float c00=a.x*a.x+b.x*b.x+.16,c01=a.x*a.y+b.x*b.y,c11=a.y*a.y+b.y*b.y+.16;
 float mid=.5*(c00+c11),dif=.5*(c00-c11),delta=sqrt(dif*dif+c01*c01);
 float high=mid+delta,low=max(.15,mid-delta);
 vec2 major=abs(c01)>.0001?normalize(vec2(c01,high-c00)):(c00>=c11?vec2(1.,0.):vec2(0.,1.));
 vec2 minor=vec2(-major.y,major.x);ellipse=position.xy*2.65;
 vec2 px=major*min(90.,sqrt(high))*ellipse.x+minor*min(90.,sqrt(low))*ellipse.y;
 gl_Position=projectionMatrix*mv;gl_Position.xy+=2.*px/viewport*gl_Position.w;
}`;
const depthFragment=`uniform float depthUnit;varying vec2 ellipse;varying vec3 observed;varying float category,range;
layout(location=0) out vec4 color;layout(location=1) out vec4 geometry;
void main(){float g=.96*exp(-.5*dot(ellipse,ellipse));if(g<.105)discard;
 float d=clamp(floor(range*256./depthUnit+.5),1.,65535.);color=vec4(observed,1.);geometry=vec4(floor(d/256.)/255.,mod(d,256.)/255.,category,1.);}`;
const colorFragment=`uniform float depthUnit;uniform sampler2D depthMap;uniform vec2 viewport;varying vec2 ellipse;varying vec3 observed;varying float category,range;
out vec4 result;void main(){
 if(category>.52)discard;vec4 z=texture(depthMap,gl_FragCoord.xy/viewport);
 if(z.a<.9||z.b>.52)discard;float nearest=(z.r*255.+z.g*255./256.)*depthUnit;
 if(abs(nearest-range)>.22+.012*range)discard;
 float w=.96*exp(-.5*dot(ellipse,ellipse));if(w<.035)discard;result=vec4(observed*w,w);
}`;
export function gaussianSurfaceMesh(adapter,description,buffer,depthUnit=1){
 const realm=adapter.realm,n=description.count;
 if(buffer.byteLength!==22*n)throw Error('Incomplete architectural Gaussian bank '+description.key);
 const g=new THREE.InstancedBufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(new realm.Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),3));
 g.setIndex(new THREE.BufferAttribute(new realm.Uint16Array([0,1,2,0,2,3]),1));
 g.setAttribute('centerCode',new THREE.InstancedBufferAttribute(new realm.Uint16Array(buffer,0,n*3),3,true));
 g.setAttribute('axisU',new THREE.InstancedBufferAttribute(new realm.Int16Array(buffer,n*6,n*3),3));
 g.setAttribute('axisV',new THREE.InstancedBufferAttribute(new realm.Int16Array(buffer,n*12,n*3),3));
 g.setAttribute('rgbKind',new THREE.InstancedBufferAttribute(new realm.Uint8Array(buffer,n*18,n*4),4,true));
 g.instanceCount=n;
 const uniforms={depthUnit:{value:depthUnit},boundsMin:{value:new THREE.Vector3().fromArray(description.min)},boundsExtent:{value:new THREE.Vector3().fromArray(description.extent)},viewport:{value:new THREE.Vector2()},depthMap:{value:null}};
 const common={glslVersion:THREE.GLSL3,uniforms,vertexShader:vertex,side:THREE.DoubleSide,toneMapped:false};
 const depth=new THREE.ShaderMaterial({...common,fragmentShader:depthFragment,depthTest:true,depthWrite:true});
 const color=new THREE.ShaderMaterial({...common,fragmentShader:colorFragment,depthTest:false,depthWrite:false,transparent:true,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendEquation:THREE.AddEquation});
 const mesh=new THREE.Mesh(g,depth);mesh.frustumCulled=false;mesh.userData.archGaussian={uniforms,depth,color};return mesh;
}

export async function attachGaussianArchitecture(adapter,url,install){
 const pass=await install(adapter,url,true),r=adapter.app.renderer,original=r.render,app=adapter.app;
 const mask=new THREE.DataTexture(new adapter.realm.Uint8Array(4),1,1,THREE.RGBAFormat);
 mask.needsUpdate=true;const size=new THREE.Vector2(),saved=new THREE.Color();adapter.architecturalPhotos=pass;
 function render(scene,cam){
   const on=scene===app.scene&&cam===app.ctl.camera&&!r.getRenderTarget()&&app.tiles.group.visible&&r.autoClear&&!r.getScissorTest();
   const result=original.call(r,scene,cam);if(!on)return result;
   const alpha=r.getClearAlpha();r.getClearColor(saved);r.getDrawingBufferSize(size);r.autoClear=false;
   try{pass.draw(original,cam,mask,size);}finally{r.setRenderTarget(null);r.setClearColor(saved,alpha);r.autoClear=true;}
   return result;
 }
 r.render=render;const previous=adapter.dispose.bind(adapter);
 adapter.dispose=()=>{if(r.render===render)r.render=original;pass.dispose();mask.dispose();previous();};
}
