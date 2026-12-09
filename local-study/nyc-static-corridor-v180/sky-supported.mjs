import {installOpenDirections} from './apply-measured-open-directions.mjs';
import {installRouteSkyline} from './route-skyline-layer.mjs';
import * as THREE from 'three';
import {StaticRepairAdapter} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/adapter.mjs';
import {skyVertexShader} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/sky-background.mjs';

const routeURL = new URL('/nyc-4dgs-preview/local-study/nyc-route-sky-win-v1/sky-route.json', import.meta.url);
const atlasURL = new URL('/nyc-4dgs-preview/local-study/nyc-route-sky-win-v1/sky-atlas.png', import.meta.url);

const fragmentShader = `
uniform sampler2D atlas;
uniform sampler2D terminalMask;
uniform sampler2D skyClass;
#ifdef CLEAN_INTERIOR
uniform sampler2D frame;
uniform vec2 frameSize;
#endif
uniform float rows;
uniform float height;
uniform vec3 route;
uniform float confidence;
varying vec3 direction;
vec2 atlasUV(float id, float u, float elevation) {
  float row = clamp(elevation * height, 0.5, height - 0.5);
  float col=mod(id,2.0);
  float lon=clamp(u,0.5/1536.0,1.0-0.5/1536.0);
  return vec2((col+lon)*0.5, (floor(id*0.5)+row/height)/ceil(rows*0.5));
}
void main(){
  vec3 ray = normalize(direction);
  if(ray.z <= 0.0) discard;
  float u = fract(0.5 + atan(ray.y, ray.x) / 6.28318530718);
  float elevation = asin(clamp(ray.z,0.0,1.0)) / 1.57079632679;
  vec2 uvA = atlasUV(route.x,u,elevation), uvB = atlasUV(route.y,u,elevation);
  vec4 a = texture2D(atlas,uvA), b = texture2D(atlas,uvB);
  vec3 horizon = vec3(140.,185.,218.)/255.;
  vec3 zenith = vec3(109.,163.,210.)/255.;
  vec3 blue = mix(horizon,zenith,smoothstep(0.0,1.0,elevation));
#ifdef CLEAN_INTERIOR
vec3 rel=cameraPosition-vec3(172.333955169,-0.225795797,4.906959999);
  vec3 rd=ray+rel/185.0;
  float forward=-dot(rd,vec3(-0.979472338,-0.014198902,0.201077921));
  vec2 localPx=vec2(576.0*(1.0+1.489240917*dot(rd,vec3(0.014494958,-0.999894943,0.0))/max(.01,forward)),400.0*(1.0-2.144506921*dot(rd,vec3(0.201056796,0.002914616,0.97957525))/max(.01,forward)));
  vec2 terminalUV=(localPx-vec2(160.,-210.))/vec2(820.,474.);
  float terminal=0.;
  if(forward>.1 && all(greaterThan(terminalUV,vec2(0.))) && all(lessThan(terminalUV,vec2(1.))))terminal=texture2D(terminalMask,terminalUV).r*(1.-smoothstep(2.,12.,length(rel*vec3(.55,1.,1.))));
  float interior=min(texture2D(skyClass,uvA).g,texture2D(skyClass,uvB).g);
  float swept=min(texture2D(skyClass,uvA).r,texture2D(skyClass,uvB).r);
  float core=smoothstep(.32,.94,interior);
  float border=smoothstep(.82,.99,swept);
  float opacity=max(core,border)*confidence;
  if(max(opacity,terminal)<.002) discard;
  if(frameSize.x<1.0) discard;
  vec3 visible=texture2D(frame,gl_FragCoord.xy/frameSize).rgb;
  float luminance=dot(visible,vec3(.2126,.7152,.0722));
  float highlight=smoothstep(.54,.75,luminance);
  float blueSpeck=smoothstep(.34,.52,visible.b-visible.r)*smoothstep(.58,.82,visible.b);
  float chroma=max(visible.r,max(visible.g,visible.b))-min(visible.r,min(visible.g,visible.b));
  float pale=smoothstep(.60,.79,luminance)*(1.-smoothstep(.12,.27,chroma));
  float edge=border*max(.88*pale,blueSpeck);
  gl_FragColor=vec4(blue,max(terminal,confidence*max(core,edge)));
#else
  a.rgb = mix(a.rgb,blue,texture2D(skyClass,uvA).r);
  b.rgb = mix(b.rgb,blue,texture2D(skyClass,uvB).r);
  float wa = (1.0-route.z)*a.a, wb = route.z*b.a;
  float cover = wa+wb;
  float alpha = confidence*smoothstep(0.12,0.92,cover);
  if(alpha < 0.003) discard;
  vec3 rgb = (wa*a.rgb + wb*b.rgb)/max(0.00001,cover);
  gl_FragColor = vec4(mix(vec3(21.,26.,32.)/255.,rgb,alpha),1.);
#endif
}`;

export class RouteSkyAdapter extends StaticRepairAdapter {
  async loadSky() {
    if (this.sky) return this.sky;
    this.check();
    const images = [];
    let data;
    try {
      const response = await fetch(routeURL);
      if (!response.ok) throw Error('Sky route HTTP '+response.status);
      data = await response.json();
      const loader = new THREE.TextureLoader();
      for (const url of [atlasURL, new URL('/nyc-4dgs-preview/local-study/nyc-route-sky-win-v1/sky-zones.png', import.meta.url),new URL('./terminal-sky.png', import.meta.url)]) {
        const source = await loader.loadAsync(url.href);
        try {
          this.check();
          const texture = this.nativeTexture(source);
          images.push(texture);
          texture.flipY = false;
          texture.colorSpace = THREE.NoColorSpace;
          texture.minFilter = texture.magFilter = THREE.LinearFilter;
          texture.generateMipmaps = false;
        } finally { source.dispose(); }
      }
    } catch (error) {
      for (const image of images) image.dispose();
      throw error;
    }
    const [texture, skyClass,terminalMask] = images;
    const uniforms={atlas:{value:texture},skyClass:{value:skyClass},terminalMask:{value:terminalMask},rows:{value:data.centres.length},
      height:{value:data.height},route:{value:[0,1,0]},confidence:{value:1}};
    const material=new this.ShaderMaterial({uniforms,vertexShader:skyVertexShader,
      fragmentShader,side:THREE.BackSide,depthTest:false,depthWrite:false,toneMapped:false});
    const mesh=new this.Mesh(this.app.sky.mesh.geometry.clone(),material);
    mesh.name='Camera-position-dependent photographed sky';
    mesh.frustumCulled=false;mesh.renderOrder=-1000;mesh.visible=false;
    const segments=data.centres.slice(1).map((end,i)=>{
      const start=data.centres[i],dx=end[0]-start[0],dy=end[1]-start[1];
      return {start,dx,dy,length2:dx*dx+dy*dy};
    });
    mesh.onBeforeRender=(_renderer,_scene,camera)=>{
      const p=camera.matrixWorld.elements;
      let closest=Infinity;
      for(let i=0;i<segments.length;i++){
        const {start,dx,dy,length2}=segments[i];
        const x=p[12]-start[0],y=p[13]-start[1];
        const along=Math.min(1,Math.max(0,(x*dx+y*dy)/Math.max(1e-9,length2)));
        const dist=(x-dx*along)**2+(y-dy*along)**2;
        if(dist>=closest)continue;
        closest=dist;uniforms.route.value=[i,i+1,along];
        const z=start[2]+along*(data.centres[i+1][2]-start[2]);
        uniforms.confidence.value=Math.max(0,1-Math.max(0,Math.hypot(Math.sqrt(dist),p[14]-z)-12)/20);
      }
    };
    // Spark blends without writing depth. Resolve its residual sky specks only
    // inside both neighbouring sky masks. Opaque foreground still wins the depth test.
    const cleanUniforms={...uniforms,frame:{value:null},frameSize:{value:[0,0]}};
    const cleanMaterial = new this.ShaderMaterial({
      uniforms:cleanUniforms,vertexShader:skyVertexShader,fragmentShader,defines:{CLEAN_INTERIOR:1},
      side:THREE.BackSide,transparent:true,depthTest:true,depthWrite:false,toneMapped:false
    });
    const clean = new this.Mesh(mesh.geometry.clone(),cleanMaterial);
    clean.name='Protected sky interior';clean.frustumCulled=false;clean.renderOrder=1000;
    // Read the current camera colour on the GPU to protect dark facade silhouettes.
    clean.onBeforeRender=(renderer)=>{
      if(renderer.getRenderTarget()){ cleanUniforms.frameSize.value=[0,0];return; }
      const {width,height}=renderer.domElement;
      let frame=cleanUniforms.frame.value;
      if(!frame || frame.image.width!==width || frame.image.height!==height){
        frame?.dispose();
        frame=new this.Texture({width,height});
        frame.isFramebufferTexture=true;
        frame.magFilter=frame.minFilter=THREE.NearestFilter;
        frame.generateMipmaps=false;frame.needsUpdate=true;
        cleanUniforms.frame.value=frame;
      }
      cleanUniforms.frameSize.value=[width,height];
      renderer.copyFramebufferToTexture(frame);
    };
    mesh.add(clean);
    const verifiedMaterial=new this.ShaderMaterial({uniforms,vertexShader:skyVertexShader,fragmentShader:'uniform sampler2D terminalMask; varying vec3 direction; void main(){vec3 ray=normalize(direction);vec3 rel=cameraPosition-vec3(172.333955169,-0.225795797,4.906959999);\n  vec3 rd=ray+rel/185.0;\n  float forward=-dot(rd,vec3(-0.979472338,-0.014198902,0.201077921));\n  vec2 localPx=vec2(576.0*(1.0+1.489240917*dot(rd,vec3(0.014494958,-0.999894943,0.0))/max(.01,forward)),400.0*(1.0-2.144506921*dot(rd,vec3(0.201056796,0.002914616,0.97957525))/max(.01,forward)));\n  vec2 terminalUV=(localPx-vec2(160.,-210.))/vec2(820.,474.);\n  float terminal=0.;\n  if(forward>.1 && all(greaterThan(terminalUV,vec2(0.))) && all(lessThan(terminalUV,vec2(1.))))terminal=texture2D(terminalMask,terminalUV).r*(1.-smoothstep(2.,12.,length(rel*vec3(.55,1.,1.))));\nif(terminal<.004)discard;\n        float local=1.-smoothstep(.75,4.5,length(rel*vec3(.6,1.,1.)));\n        vec3 blue=mix(vec3(140.,185.,218.),vec3(109.,163.,210.),smoothstep(0.,1.,asin(clamp(ray.z,0.,1.))/1.57079633))/255.;\n        gl_FragColor=vec4(blue,terminal*local);}',side:THREE.BackSide,transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
    const verified=new this.Mesh(mesh.geometry.clone(),verifiedMaterial);verified.frustumCulled=false;verified.renderOrder=1001;mesh.add(verified);
    const routeSkyline=await installRouteSkyline(this,mesh,cleanUniforms);
    const releaseAir=await installOpenDirections(this,mesh);
    this.root.add(mesh);
    this.sky={mesh,releaseAir,routeSkyline,texture,skyClass,terminalMask,verified,cleanUniforms,spec:this.manifest.sky};
    return this.sky;
  }
  dispose() {
    if (!this.dead && this.sky) {
      this.sky.releaseAir();
      this.sky.routeSkyline.dispose();this.sky.verified.material.dispose();this.sky.verified.geometry.dispose();this.sky.skyClass.dispose();this.sky.terminalMask.dispose();
      this.sky.cleanUniforms.frame.value?.dispose();
    }
    super.dispose();
  }
}
