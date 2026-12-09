// Shared display-space sky colors. The dome and the photographed silhouette passes
// must agree at their boundary, including when the sky observation has low confidence.
const horizon='vec3(239.,246.,251.)',zenith='vec3(119.,183.,230.)';
export function gradeSkySource(source){
  return source.replaceAll('vec3(140.,185.,218.)',horizon).replaceAll('vec3(109.,163.,210.)',zenith)
    .replace('mix(clearColor,sky,strength)','sky')
    .replace('mix(vec3(21.,26.,32.)/255.,rgb,alpha)','mix(blue,rgb,alpha)');
}
export function gradeSkyGroup(group){
  group?.traverse(o=>{
    for(const m of [].concat(o.material??[])){
      if(!m.fragmentShader)continue;
      const patched=gradeSkySource(m.fragmentShader);
      if(patched!==m.fragmentShader){m.fragmentShader=patched;m.needsUpdate=true;}
    }
  });
}

// Surveyed lamp positions from the timed lens tile. At the third position the
// static tile also contains two housings and the adjoining arm, wider than the lens.
export const fixtureShader=`
float boxDistance(vec3 p,vec3 lo,vec3 hi){return length(max(max(lo-p,p-hi),vec3(0.)));}
float housingFade(vec3 p,vec3 eye,vec3 lo,vec3 hi){
  float overlap=1.-smoothstep(.06,.30,boxDistance(p,lo,hi));
  return mix(1.,smoothstep(2.8,6.2,boxDistance(eye,lo,hi)),overlap);
}
float fixtureFade(vec3 p,vec3 eye){
  if(distance(p,eye)>14.)return 1.;
  float a=housingFade(p,eye,vec3(24.7,6.4,3.),vec3(26.5,7.9,5.1));
  float b=housingFade(p,eye,vec3(95.8,7.9,1.65),vec3(98.1,9.8,3.8));
  float c=housingFade(p,eye,vec3(118.35,1.85,4.35),vec3(121.15,6.05,6.6));
  return min(a,min(b,c));
}`;
export function fadeOpaqueFixture(program){
  const vertex='#include <begin_vertex>',fragment='#include <clipping_planes_fragment>';
  program.vertexShader='varying vec3 closeOffset;\n'+program.vertexShader.replace(vertex,
    vertex+'\ncloseOffset=(modelMatrix*vec4(transformed,1.)).xyz-cameraPosition;');
  program.fragmentShader='varying vec3 closeOffset;\n'+fixtureShader+'\n'+program.fragmentShader.replace(fragment,
    fragment+'\nfloat coverage=smoothstep(.34,1.52,length(closeOffset))*fixtureFade(cameraPosition+closeOffset,cameraPosition);'+
    'if(coverage<=fract(dot(floor(gl_FragCoord.xy),vec2(.754877666,.569840296))))discard;');
}

// Spark decodes the sorted splat immediately before it projects its ellipse.
// At that point viewCenter already includes the live camera and the tile transform.
export function fadeSplatShader(source){
  const marker='vRgba = rgba;';
  const projected='float scale1 = min(maxPixelRadius, adjustedStdDev * sqrt(eigen1));';
  if([marker,projected].some(key=>source.split(key).length!==2))throw Error('Unsupported native splat projection');
  const main='void main()';
  if(source.split(main).length!==2)throw Error('Unsupported native splat entry');
  return source.replace(main,fixtureShader+'\n'+main).replace(marker,`
    vec3 nearRay = normalize(viewCenter);
    float nearVariance;
    if (enableCovSplats) {
      vec3 r = transpose(renderToViewBasis)*nearRay;
      nearVariance = dot(xxyyzz, r*r)+2.0*dot(xyxzyz,vec3(r.x*r.y,r.x*r.z,r.y*r.z));
    } else {
      vec4 rotation = quatQuat(renderToViewQuat,quaternion);
      vec3 localRay = quatVec(vec4(-rotation.xyz,rotation.w),nearRay);
      vec3 extent = localRay*scales;
      nearVariance = dot(extent,extent);
    }
    float clearance = length(viewCenter)-min(2.0,2.4*sqrt(max(0.0,nearVariance)));
    rgba.a *= smoothstep(0.34,1.52,clearance);
    if(length(viewCenter)<14.){
      vec3 nearWorld=cameraPosition+transpose(mat3(viewMatrix))*viewCenter;
      rgba.a*=fixtureFade(nearWorld,cameraPosition);
    }
    if(rgba.a<minAlpha)return;
    `+marker).replace(projected,`
    // Large, low-opacity blobs smear neighbouring edges when a chase camera moves
    // off the surveyed trajectory. Protect thin poles and edge-on pavement by
    // measuring the *minor* projected radius and the depth occupied along this ray.
    float minorAngle = sqrt(max(0.0,eigen2))/max(1.0,focal.y);
    float blurWeight = smoothstep(.023,.075,minorAngle)
                     * smoothstep(.045,.18,sqrt(max(0.0,nearVariance)))
                     * (1.0-smoothstep(7.0,16.0,length(viewCenter)))
                     * (1.0-smoothstep(.45,.88,rgba.a));
    rgba.a *= 1.0-.92*blurWeight;
    if(rgba.a<minAlpha)return;
    vRgba.a=rgba.a;
    `+projected);
}

export function installChaseVisibility(adapter,observed,initialSky){
  const {app}=adapter;
  const splats=app.spark.material,originalShader=splats.vertexShader;
  const revised=fadeSplatShader(originalShader);
  const mat=new adapter.ShaderMaterial({
    side:app.sky.material.side,depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 direction;
      void main(){direction=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
    fragmentShader:`varying vec3 direction;
      void main(){
        float z=normalize(direction).z;if(z<-.075)discard;
        float elevation=asin(clamp(z,0.,1.))/1.570796327;
        vec3 color=mix(`+horizon+`,`+zenith+`,smoothstep(0.,1.,elevation))/255.;
        gl_FragColor=vec4(color,1.);
      }`
  });
  // Geometry belongs to the native sky. Keep its lifetime with the native player.
  const dome=new adapter.Mesh(app.sky.mesh.geometry,mat);
  dome.name='Fifth Avenue daylight';dome.renderOrder=-10000;dome.frustumCulled=false;
  dome.visible=!!initialSky;adapter.root.add(dome);
  splats.vertexShader=revised;splats.needsUpdate=true;
  const originalSet=adapter.setSky.bind(adapter),snapshot=adapter.snapshot.bind(adapter);
  const dispose=adapter.dispose.bind(adapter);
  if(observed)gradeSkyGroup(adapter.sky?.mesh);
  adapter.setSky=async on=>{
    if(observed){await originalSet(on);if(on)gradeSkyGroup(adapter.sky?.mesh);}
    dome.visible=!!on;return adapter.snapshot();
  };
  adapter.snapshot=()=>({...snapshot(),sky_visible:dome.visible});
  adapter.chaseVisibility={dome};
  adapter.dispose=()=>{
    if(adapter.dead)return;
    if(splats.vertexShader===revised){splats.vertexShader=originalShader;splats.needsUpdate=true;}
    dome.removeFromParent();mat.dispose();dispose();
  };
}
