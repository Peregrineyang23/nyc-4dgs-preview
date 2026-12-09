import {DefaultLoadingManager,TextureLoader} from 'three';
if(new URLSearchParams(location.search).has('archshell'))DefaultLoadingManager.addHandler(/^facade-shell-page-[0-9]+[.]png$/,new TextureLoader());
if(new URLSearchParams(location.search).has('chaseclear'))DefaultLoadingManager.addHandler(/^(real-facade-detail|flow-measured-facades)-[0-9]+[.](png|jpg)$/,new TextureLoader());
import {installChaseVisibility} from './chase-visibility.mjs';
import {initialNativeScene,selectGaussianFromQuery,nativeSceneReady} from './gaussian-entry.mjs';
import {installMeasuredBackground} from '/nyc-4dgs-preview/local-study/nyc-review-studio/native-fixtures/measured-background.mjs';
import {correctFacadeOverlap} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/facade-overlap.mjs';
import {makeSurveyTexture} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/local-surface-colors.mjs';
import {installRoadOcclusion} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/road-occlusion.mjs';
import {installAvenue} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/avenue-road.mjs';
import {installCornerRoad} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/corner-road-surface.mjs';
import {installCrossing} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/crossing-surface.mjs';
import {installTrafficBackground} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/traffic-reveal-layer.mjs';
import {bindPhotoSupport} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/photo-support.mjs';
import {installMovingSceneReflections} from '/nyc-4dgs-preview/local-study/nyc-vehicle-reflections-v1/moving-scene-reflections.mjs';
import {installAngularAppearance} from '/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/angular-material.mjs';
import {RouteSkyAdapter as StaticRepairAdapter} from '/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/sky-supported.mjs';
const $=id=>document.getElementById(id),base=new URL('/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/',location.origin);
let showSky=true;
let appearance,manifest,iframe,adapter,showTesla=true,loading=false,mode='chase',active='footprint';
let contactTrial=null,contactEpoch=0;

let reflections=null,reflectionEnabled=true,reflectionSpecPromise=null,reflectionChanging=false,reflectionMode='local';
const reflectionBase=new URL('/nyc-4dgs-preview/local-study/nyc-vehicle-reflections-v1/',location.origin);
function reflectionLabel(){return !reflections?'原版':reflections.snapshot().local_scene?.visible_proxy_count?'三维＋全景':'全景';}
function setReflectionMode(next){if(loading||reflectionChanging||!reflections||!['local','panorama'].includes(next))throw Error('Reflection mode unavailable');reflectionMode=next;$('reflectionMode').value=next;return reflections.setMode(next);}
function disposeReflections(){reflections?.dispose();reflections=null;}
async function installReflections(){
 if(!reflectionEnabled)return;
 reflectionSpecPromise??=fetch(new URL('probes.json',reflectionBase)).then(async r=>{if(!r.ok)throw Error('车身反射参考加载失败');return r.json();});
 const expected=adapter,spec=await reflectionSpecPromise;
 if(adapter!==expected||expected.dead)throw Error('Scene changed while loading reflection references');
 reflections=await installMovingSceneReflections(expected,{...spec,local_capture:{...spec.local_capture,mode:reflectionMode}},reflectionBase);
}
async function setReflections(on){
 if(loading||reflectionChanging||!adapter)throw Error('请先打开场景');
 const button=$('reflections');reflectionChanging=true;controls(false);
 try{reflectionEnabled=!!on;disposeReflections();await installReflections();}
 finally{reflectionChanging=false;button.textContent='车身反射：'+reflectionLabel();button.disabled=loading||!adapter;controls(!!adapter);}
 return reflections?.snapshot()??{enabled:false};
}

function disposeContactTrial(){contactEpoch++;contactTrial?.dispose();contactTrial=null;}
async function setContactTrial(on){
 if(!on){disposeContactTrial();return {enabled:false,display_z_offset:0,measured_drive_modified:false,camera_modified:false};}
 if(loading||!adapter||!['strict','footprint'].includes(active))throw Error('Contact trial requires an open matching road candidate');
 const expectedAdapter=adapter,expectedKey=active,expectedApp=adapter.app,spec={...manifest.contact_trial,profile:manifest.contact_profiles[expectedKey]};
 const visible=()=>adapter===expectedAdapter&&active===expectedKey&&expectedApp.sceneKey===manifest.scenes[expectedKey].url+':'+manifest.scenes[expectedKey].count&&!!expectedAdapter.entries.get('road-route-v3')?.group.visible;
 if(!spec||!visible())throw Error('Visible matching route-v3 geometry required');
 disposeContactTrial();const epoch=contactEpoch;
 const [{RoadContactCorrection},response]=await Promise.all([import('/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/road-contact.mjs'),fetch(new URL(spec.profile.url,base))]);
 if(!response.ok)throw Error('Contact profile HTTP '+response.status);const bytes=await response.arrayBuffer();
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(actual!==spec.profile.sha256)throw Error('Contact trial profile hash mismatch');
 const profile=JSON.parse(new TextDecoder().decode(bytes));
 if(profile.source_geometry_sha256!==expectedAdapter.entries.get('road-route-v3').spec.asset.sha256||profile.source_drive_sha256!==manifest.scenes[expectedKey].files['drive.json'])throw Error('Contact geometry/drive mismatch');
 if(epoch!==contactEpoch||loading||!visible())throw Error('Scene changed during lazy contact loading');
 contactTrial=new RoadContactCorrection(expectedApp,profile,visible,{diagnosticTrial:true});return contactTrial.snapshot();
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const originLabel=x=>({real_photo:'实拍纹理',real_photo_with_ai_texture:'含AI局部纹理',real_photo_colour_interpolation:'实拍色彩插值，含美术补全'}[x]??x);
function fail(e){$('state').textContent=String(e);$('state').classList.add('error');console.error(e);}
function lockFrame(blocked){const host=$('host');host.setAttribute('aria-busy',String(loading));$('frameGuard').hidden=!blocked;if(!iframe)return;if(blocked){host.focus({preventScroll:true});iframe.blur();}iframe.inert=blocked;iframe.style.pointerEvents=blocked?'none':'';}
function hideFrame(message){$('frameGuard').textContent=message;lockFrame(true);if(iframe){iframe.hidden=true;iframe.contentWindow.__rs?.setPlaying(false);}}
function sync(){if(!adapter)return;const s=adapter.snapshot();$('gs').checked=s.gs_visible;for(const input of document.querySelectorAll('#layers input')){input.checked=input.dataset.layer.startsWith('survey-')?!!adapter.surveyParts?.[input.dataset.layer.slice(7)]:input.dataset.layer==='sky'?s.sky_visible:!!s.static_meshes.find(e=>e.id===input.dataset.layer)?.visible;}for(const k of ['original','strict','footprint'])$(k).setAttribute('aria-pressed',String(active===k));}
function controls(enabled){enabled=enabled&&!reflectionChanging;$('reflectionMode').disabled=!enabled||loading||!reflections;$('reflections').disabled=!enabled||loading;$('appearance').disabled=!enabled||loading||active!=='footprint';for(const id of ['chase','free','tesla','gs','original','strict','footprint','gaussian','meshOnly','hybrid'])$(id).disabled=!enabled||loading;for(const b of document.querySelectorAll('#layers input'))b.disabled=!enabled||loading||(active!=='original'&&adapter?.app.tiles.group.visible&&manifest.scenes[active].required_mesh_ids.includes(b.dataset.layer));}
function debug(){if(!adapter||loading)return;try{adapter.check();$('debug').textContent=JSON.stringify({...adapter.snapshot(),vehicle_reflections:reflections?.snapshot()??{enabled:false}},null,2);$('reflections').textContent='车身反射：'+reflectionLabel();const a=adapter.app;$('state').textContent=`${a.getStats().T.toFixed(3)} / 30.000 秒 · ${a.ctl.mode} · ${manifest.scenes[active].label} · 静态修复预览`;sync();controls(true);}catch(e){disposeContactTrial();hideFrame('原生场景发生变化，已隐藏视窗。请用上方“重新加载所选场景”恢复完整组合。');disposeReflections();disposeAppearance();adapter.dispose();adapter=null;controls(false);$('open').textContent='重新加载所选场景';fail(e);}}
function addChoice(id,label,handler){const l=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.dataset.layer=id;input.disabled=true;l.append(input,document.createTextNode(' '+label));$('layers').append(l);input.onchange=async()=>{input.disabled=true;try{await handler(input.checked);debug();}catch(e){fail(e);sync();}finally{controls(!!adapter);}};}
function observeCamera(a){if(a.__staticRepairModeObserver)return;const native=a.ctl.onModeChange;a.ctl.onModeChange=m=>{native?.(m);mode=m;$('chase').setAttribute('aria-pressed',String(m==='chase'));$('free').setAttribute('aria-pressed',String(m==='free'));};a.__staticRepairModeObserver=true;}
async function waitScene(a,spec){const spark=spec.architectureStreaming?a.spark:null,shown=spark?.visible;if(spark)spark.visible=false;try{const start=performance.now();let progress=start,loaded=-1;while(performance.now()-progress<45000&&performance.now()-start<180000){if(spec.architectureStreaming){a.ctl.reach={radius:spec.architectureStreaming.radius,ahead:spec.architectureStreaming.ahead};const n=a.getStats().loaded;if(n!==loaded){loaded=n;progress=performance.now();}}if(nativeSceneReady(a,spec))return;await sleep(120);}throw Error('Street tiles did not finish loading');}finally{if(spark)spark.visible=shown;}}
function saveCamera(a){return {T:a.getStats().T,playing:a.playing,mode:a.ctl.mode,freePos:a.ctl.freePos.toArray(),freeYaw:a.ctl.freeYaw,freePitch:a.ctl.freePitch,orbit:a.ctl.orbit};}
function restoreCamera(a,s){a.setPlaying(false);a.seek(s.T);a.ctl.setMode(s.mode);if(s.mode==='free'){a.ctl.freePos.fromArray(s.freePos);a.ctl.freeYaw=s.freeYaw;a.ctl.freePitch=s.freePitch;}else if(s.mode==='chase'&&(s.orbit.az!==0||s.orbit.el!==0||s.orbit.zoom!==1))a.ctl.setOrbit(s.orbit.az*180/Math.PI,s.orbit.el*180/Math.PI,s.orbit.zoom);}
function entryTime(){
  const raw=new URLSearchParams(location.search).get('at');
  if(raw==='end')return 30;
  const t=Number(raw);
  return raw!==null && raw.trim()!=='' && Number.isFinite(t) && t>=0 && t<=30 ? t : 0;
}
async function waitForSortedView(app){
  const deadline=performance.now()+(new URLSearchParams(location.search).has('archshell')?125000:45000);
  let stable=0,lastSort=-1,lastCount=-1,since=0,firstFrame=0;
  while(performance.now()<deadline){
    const spark=app.spark,origin=spark.display?.viewOrigin,eye=app.ctl.camera.position;
    const now=performance.now(),count=app.getStats().drawn,sort=spark.lastSortTime;
    const frame=app.renderer.info.render.frame;
    const street=app.tiles.live?.get('nyc-environment')?.mesh;
    const mapping=spark.display?.mapping??[];const mainMeshes=new Set([street]);if(new URLSearchParams(location.search).has('archshell'))for(const [id,l] of app.tiles.live)if(/^(facade-block|observed-street|architectural-surface)-/.test(id))mainMeshes.add(l.mesh);const secondary=mapping.reduce((n,m)=>n+(mainMeshes.has(m.node)?0:m.count),0);const hasStreet=!street||(count>secondary&&mapping.some(m=>mainMeshes.has(m.node)&&m.count>0));
    if(!hasStreet || !origin || origin.distanceTo(eye)>.15 || !count || !Number.isFinite(sort)){
      lastCount=-1;stable=0;
    }else{
      if(count!==lastCount){lastCount=count;stable=0;since=now;firstFrame=frame;}
      if(sort!==lastSort){stable++;lastSort=sort;}
      const settled=now-since>=450 && frame>=firstFrame+3 && !spark.sorting && spark.sortTimeoutId===undefined;
      const displayed=spark.orderingTexture&&spark.activeSplats>0&&spark.sortedCenter?.distanceTo(eye)<.15&&spark.sortedDir?.dot(app.ctl.camera.getWorldDirection(eye.clone()))>.999;
      if(stable>=3 || (stable>=1 && (settled || (displayed&&frame>=firstFrame+1))))return;
    }
    await sleep(65);
  }
  throw Error('该机位的高斯尚未完成绘制，请重新加载场景');
}
async function choose(key){if(loading||reflectionChanging)return;disposeContactTrial();if(manifest.review_hold&&!manifest.research_open_allowed)throw Error('资产复核中，候选尚未开放');if(!manifest.scenes[key])throw Error('Unknown comparison');loading=true;controls(false);$('open').disabled=true;$('state').classList.remove('error');$('state').textContent='加载实际场景，保留当前相机与时间…';$('frameGuard').textContent='加载完整场景组合中，暂时锁定视窗输入…';lockFrame(true);if(iframe)iframe.hidden=false;let a,saved;
 try{const spec=manifest.scenes[key];if(!iframe){iframe=document.createElement('iframe');iframe.title='原生 GS 与局部静态修复混合';iframe.allow='fullscreen';$('host').append(iframe);lockFrame(true);const sparse=manifest.scenes.gaussian;const u=sparse?.nativePatchPlayer?new URL(sparse.nativePatchPlayer,new URL(sparse.url,location.origin)):new URL('/nyc-4dgs-preview/viewer/',location.origin);u.search=new URLSearchParams({scene:spec.id,t:String(entryTime()),paused:'1',cam:'chase',mode:'stitched',colour:'camera',paint:'referenceblue',clouds:'0',car:'1',ribbon:'0',ground:'0',groundFilter:'0',photo:'off',dpr:'1'});iframe.src=u;
  if(new URLSearchParams(location.search).has('open')){
    requestAnimationFrame(()=>$('host').scrollIntoView({block:'start',behavior:'instant'}));
  }
  const start=performance.now();while(performance.now()-start<45000){a=iframe.contentWindow.__rs;if(a?.drive&&a?.tiles)break;await sleep(120);}if(!a?.drive)throw Error('Native viewer initialization failed');await waitScene(a,spec);observeCamera(a);a.setPlaying(false);a.ctl.setMode('chase');a.seek(entryTime());
 }else{a=iframe.contentWindow.__rs;if(!a?.drive)throw Error('Native app missing');saved=saveCamera(a);a.setPlaying(false);disposeReflections();disposeAppearance();adapter?.dispose();adapter=null;if(a.sceneKey!==spec.url+':'+spec.count){await Promise.race([a.loadScene(spec.url),sleep(45000).then(()=>{throw Error('Native scene request timed out');})]);}restoreCamera(a,saved);await waitScene(a,spec);restoreCamera(a,saved);}
 const local={...manifest,layers:manifest.layer_sets[key],base_scene_url:spec.url,required_mesh_ids:spec.required_mesh_ids};adapter=new StaticRepairAdapter(a,local,base);adapter.wallElevations=spec.elevations??null;adapter.observedFrontages=spec.observedFrontages??null;active=key;renderLayerControls(local.layers);a.showCar=showTesla;a.car.visible=showTesla;
 if(key!=='original'&&key!=='gaussian'){await adapter.setRepresentation('hybrid');await adapter.setSky(active==='footprint' && showSky);}else await adapter.setRepresentation('gs_only');
 if(new URLSearchParams(location.search).has('chaseclear')&&(key==='footprint'||key==='gaussian'))installChaseVisibility(adapter,key==='footprint',showSky);
 if(key==='gaussian'&&spec.architecturalLayer){const {attachGaussianArchitecture}=await import('./architectural-surfels.mjs');const {installArchitecturalPhotos}=await import('./architectural-photos.mjs');await attachGaussianArchitecture(adapter,new URL('./architectural-shell-scene/architecture/gaussians/',import.meta.url).href,installArchitecturalPhotos); }
 if(key==='footprint'&&spec.architecturalLayer){const wall=adapter.entries.get(spec.architecturalLayer.id);if(!wall)throw Error('Architectural photographs failed to load');wall.group.traverse(o=>{if(o.isMesh){o.material.alphaTest=.46;o.material.map.anisotropy=Math.min(8,a.renderer.capabilities.getMaxAnisotropy());o.material.needsUpdate=true;}}); }
 if(key==='footprint'){
  // Draw the photographed surfaces into openings without cutting off existing Gaussian coverage.
  const observedShaft=[];
  adapter.entries.get('observed-pole-sections').group.traverse(o=>{if(o.isMesh && o.name==='Observed_bus_stop_shaft')observedShaft.push(o);});
  if(observedShaft.length!==1)throw Error('Missing measured bus stop shaft');
  const displayStop=object=>{
    if(!object.isMesh)return;
    object.renderOrder=1;
    for(const m of [].concat(object.material))m.depthWrite=false;
  };
  observedShaft.forEach(displayStop);
  adapter.entries.get('observed-bus-stop').group.traverse(displayStop);
  const photoCentres=manifest.bus_stop_photo_track,postParts=[...observedShaft];
  adapter.entries.get('observed-bus-stop').group.traverse(o=>{if(o.isMesh)postParts.push(o);});
  const photoDistance=position=>{
    let best=Infinity;
    for(let i=1;i<photoCentres.length;i++){
      const p=photoCentres[i-1],q=photoCentres[i];
      const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2],x=position[12]-p[0],y=position[13]-p[1],z=position[14]-p[2];
      const along=Math.min(1,Math.max(0,(x*dx+y*dy+z*dz)/(dx*dx+dy*dy+dz*dz)));
      best=Math.min(best,Math.hypot(x-along*dx,y-along*dy,z-along*dz));
    }
    return best;
  };
  for(const original of postParts){
    const detail=original.clone(false);
    detail.name=original.name+' photographic detail';
    detail.material=original.material.clone();
    detail.material.transparent=true;detail.material.depthWrite=false;detail.material.alphaTest=.01;
    detail.renderOrder=50;
    detail.onBeforeRender=(_renderer,_scene,camera)=>{
      for(let p=original;p;p=p.parent){if(!p.visible){detail.material.opacity=0;return;}} const t=Math.max(0,Math.min(1,(photoDistance(camera.matrixWorld.elements)-.55)/2.65));
      detail.material.opacity=adapter.app.tiles.group.visible ? .10+.80*t*t*(3.-2.*t) : 1.;
    };
    original.parent.add(detail);adapter.root.attach(detail);
  }
  adapter.entries.get('terminal-left-survey').group.traverse(mesh=>{if(mesh.isMesh){mesh.renderOrder=-4;mesh.material.depthWrite=false;}});
  const freeTraffic=await installTrafficBackground(adapter,adapter.entries.get('observed-storefronts').group,new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/traffic-volume.png',import.meta.url));
  const disposeWithTraffic=adapter.dispose.bind(adapter);
  adapter.dispose=()=>{freeTraffic();disposeWithTraffic();};
  const stereo=adapter.entries.get('terminal-photo-stereo').group;
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=55;
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/30,(e[13]+.226)/7,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .95*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  {
  const stereo=adapter.entries.get('terminal-measured-windows').group;
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=56;
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/30,(e[13]+.226)/7,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .86*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  }
  {
  const rightStreet=adapter.entries.get('right-street-surfaces').group;
  const surveyedFaces=[];
  rightStreet.traverse(mesh=>{if(mesh.isMesh)surveyedFaces.push(mesh);});
  for(const mesh of surveyedFaces){
    mesh.material.depthTest=true;mesh.material.depthWrite=false;
    mesh.onBeforeRender=()=>{mesh.material.colorWrite=!adapter.app.tiles.group.visible;};
    const detail=mesh.clone(false);
    detail.material=mesh.material.clone();detail.material.transparent=true;
    detail.material.depthTest=true;detail.material.depthWrite=false;
    detail.material.alphaTest=.015;detail.renderOrder=68;
    const lens={value:800.};
    const shaderHook=detail.material.onBeforeCompile.bind(detail.material);
    detail.material.onBeforeCompile=(shader,renderer)=>{
      shaderHook(shader,renderer);shader.uniforms.streetFocal=lens;
      shader.vertexShader='varying vec3 observedStreetWorld;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nobservedStreetWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader='varying vec3 observedStreetWorld;uniform float streetFocal;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`
        vec3 nominal=observedStreetWorld-vec3(172.333955,-.225796,4.90696);
        vec3 viewRay=observedStreetWorld-cameraPosition;
        float dist=max(1.,length(viewRay)),d0=max(1.,length(nominal));
        float cs=dot(normalize(nominal),normalize(viewRay));
        float spread=streetFocal*sqrt(max(0.,1.-cs*cs))*.048*d0/dist;
        float confidence=(1.-smoothstep(.45,1.85,spread))*smoothstep(.69,.98,dist/d0)*smoothstep(.965,.994,cs);
        diffuseColor.a*=confidence;
        #include <alphatest_fragment>`);
    };
    detail.material.customProgramCacheKey=()=>'measured-street-projection-uncertainty-v1';
    detail.onBeforeRender=(renderer,_s,camera)=>{
      lens.value=Math.abs(camera.projectionMatrix.elements[5])*renderer.domElement.height*.5;
      detail.material.opacity=rightStreet.visible&&adapter.app.tiles.group.visible?.97:0.;
    };
    rightStreet.add(detail);adapter.root.attach(detail);
  }
  const measuredCurbs=adapter.entries.get('measured-curb-faces').group;
  const curbSources=[];
  measuredCurbs.traverse(mesh=>{if(mesh.isMesh)curbSources.push(mesh);});
  const curbDetails=[];
  for(const mesh of curbSources){
    mesh.material.depthWrite=false;
    mesh.onBeforeRender=()=>{mesh.material.colorWrite=!adapter.app.tiles.group.visible;};
    const detail=mesh.clone(false);
    detail.material=mesh.material.clone();
    detail.material.transparent=true;detail.material.alphaTest=.008;
    detail.material.depthTest=true;
    detail.material.depthWrite=false;
    detail.renderOrder=65;
    detail.onBeforeRender=()=>{detail.material.opacity=measuredCurbs.visible&&adapter.app.tiles.group.visible?1:0;};
    mesh.parent.add(detail);adapter.root.attach(detail);curbDetails.push(detail);
  }
  const releaseCurbs=adapter.dispose.bind(adapter);
  adapter.dispose=()=>{for(const mesh of curbDetails){mesh.removeFromParent();mesh.material.dispose();} releaseCurbs();};
  const centerlineGroup=adapter.entries.get('observed-avenue-centerline').group;
  const centerlineSources=[];
  centerlineGroup.traverse(mesh=>{if(mesh.isMesh)centerlineSources.push(mesh);});
  const centerlineDetails=[];
  for(const mesh of centerlineSources){
    mesh.material.depthWrite=false;
    mesh.onBeforeRender=()=>{mesh.material.colorWrite=!adapter.app.tiles.group.visible;};
    const detail=mesh.clone(false);
    detail.material=mesh.material.clone();
    detail.material.transparent=true;
    detail.material.depthTest=true;
    detail.material.depthWrite=false;
    detail.renderOrder=69;
    detail.onBeforeRender=()=>{detail.material.opacity=centerlineGroup.visible&&adapter.app.tiles.group.visible?1:0;};
    mesh.parent.add(detail);adapter.root.attach(detail);centerlineDetails.push(detail);
  }
  const releaseCenterline=adapter.dispose.bind(adapter);
  adapter.dispose=()=>{for(const mesh of centerlineDetails){mesh.removeFromParent();mesh.material.dispose();} releaseCenterline();};
  await installMeasuredBackground(adapter,'surveyed-block-background');
  const physicalRoofs=adapter.entries.get('stereo-building-surfaces').group;
  physicalRoofs.traverse(mesh=>{
    if(!mesh.isMesh)return;
    mesh.geometry.setAttribute('roofStation',mesh.geometry.getAttribute('uv1'));
    const prior=mesh.material.onBeforeCompile.bind(mesh.material);
    mesh.material.onBeforeCompile=shader=>{
      prior(shader);
      shader.vertexShader='attribute vec2 roofStation; varying vec3 roofPoint; varying vec3 roofObserver;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nroofPoint=(modelMatrix*vec4(transformed,1.)).xyz; roofObserver=vec3(roofStation,5.2);');
      shader.fragmentShader='varying vec3 roofPoint; varying vec3 roofObserver;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nvec3 measured=roofObserver-roofPoint, local=cameraPosition-roofPoint; float ratio=length(local)/max(1.,length(measured)); if(ratio<.48||ratio>2.35||dot(normalize(local),normalize(measured))<.944) discard;');
    };
    mesh.material.customProgramCacheKey=()=> 'surveyed-facades-observer-cone-v1';
    mesh.material.needsUpdate=true;
  });

  await correctFacadeOverlap(adapter,manifest.facade_overlap,photoDistance);
  const stereo=adapter.entries.get('avenue-window-planes').group;
  const patchPhoto=await makeSurveyTexture(adapter);
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=61;
    patchPhoto(face.material);patchPhoto(data.material);
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/30,(e[13]+.226)/7,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .95*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  }
  {
  const stereo=adapter.entries.get('extended-far-facades').group;
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=62;
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/30,(e[13]+.226)/7,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .95*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  }


  {
  const stereo=adapter.entries.get('extended-approach').group;
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=58;
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/30,(e[13]+.226)/7,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .93*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  }
  {
  const stereo=adapter.entries.get('reverse-corner').group;
  const faces=[];stereo.traverse(o=>{if(o.isMesh)faces.push(o);});
  for(const face of faces){
    face.renderOrder=-6;face.material.depthWrite=false;face.onBeforeRender=()=>{face.material.colorWrite=!adapter.app.tiles.group.visible;};
    const data=face.clone(false);data.material=face.material.clone();data.material.transparent=true;data.material.depthWrite=false;data.material.depthTest=true;data.material.alphaTest=.012;data.renderOrder=57;
    data.onBeforeRender=(_r,_s,camera)=>{
      const e=camera.matrixWorld.elements;
      const away=Math.min(1,Math.max(0,(photoDistance(e)-.60)/2.5));
      const dist=Math.hypot((e[12]-172.334)/13,(e[13]+.226)/4,(e[14]-4.907)/4);
      const t=Math.max(0,1-dist);
      data.material.opacity=stereo.visible && adapter.app.tiles.group.visible ? .91*away*t*t*(3-2*t) : 0;
    };
    stereo.add(data);adapter.root.attach(data);
  }
  }
  await installCrossing(adapter,manifest.measured_crossing,new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/crossing-height.png',import.meta.url),photoDistance);
  installCornerRoad(adapter,manifest.corner_road,photoDistance);
  await installAvenue(adapter,manifest.avenue_road,new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/pavement-height.png',import.meta.url),photoDistance);
  await installRoadOcclusion(adapter,manifest.avenue_road,new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/surveyed-road-support.png',import.meta.url));
  const concrete=adapter.entries.get('measured-concrete').group;
  const concreteFaces=[];concrete.traverse(o=>{if(o.isMesh)concreteFaces.push(o);});
  for(const original of concreteFaces){
    original.renderOrder=-3;original.material.depthWrite=false;
    const detail=original.clone(false);detail.material=original.material.clone();detail.material.transparent=true;detail.material.depthWrite=false;detail.material.alphaTest=.01;detail.renderOrder=52;
    detail.onBeforeRender=(_r,_s,camera)=>{const e=camera.matrixWorld.elements;const away=Math.max(0,Math.min(1,(photoDistance(e)-.55)/2.65));detail.material.opacity=concrete.visible && adapter.app.tiles.group.visible ? .96*away : 0.;};
    original.parent.add(detail);adapter.root.attach(detail);
  }
  const leftGroup=adapter.entries.get('terminal-left-survey').group;
  const textureSource=await import('/nyc-4dgs-preview/local-study/nyc-static-repair-road-v3/lib/three.module.js');
  const featherSource=await new textureSource.TextureLoader().loadAsync(new URL('/nyc-4dgs-preview/local-study/nyc-static-corridor-v180/front-feather.png',import.meta.url).href);
  const feather=adapter.nativeTexture(featherSource);featherSource.dispose();feather.flipY=false;feather.colorSpace=textureSource.SRGBColorSpace;feather.needsUpdate=true;
  const verifiedFaces=[];leftGroup.traverse(node=>{if(node.isMesh)verifiedFaces.push(node);});
  for(const original of verifiedFaces){
    const detail=original.clone(false);
    detail.material=original.material.clone();
    detail.material.transparent=true;detail.material.depthWrite=false;detail.material.depthTest=true;
    detail.material.map=feather;detail.material.alphaTest=.001;detail.renderOrder=51;
    detail.material.addEventListener('dispose',()=>feather.dispose());
    detail.onBeforeRender=(_renderer,_scene,camera)=>{
      const e=camera.matrixWorld.elements;
      const linear=Math.max(0,Math.min(1,1-Math.hypot((e[12]-172.334)/17,(e[13]+.226)/5,(e[14]-4.907)/3.2)));
      const away=Math.max(0,Math.min(1,(photoDistance(e)-.35)/2.4));
      detail.material.opacity=leftGroup.visible && adapter.app.tiles.group.visible ? .78*away*linear*linear*(3.-2.*linear):0.;
    };
    leftGroup.add(detail);adapter.root.attach(detail);
  }

  adapter.entries.get('street-bed').group.traverse(mesh=>{
    if(!mesh.isMesh)return;
    mesh.renderOrder=-5;
    for(const m of [].concat(mesh.material))m.depthWrite=false;
  });
  for(const id of ['registered-block','terminal-materials','terminal-observations','observed-fixture-hulls'])adapter.entries.get(id).group.traverse(object=>{
    if(!object.isMesh)return;
    object.renderOrder=1;
    for(const material of Array.isArray(object.material)?object.material:[object.material]){
      material.depthWrite=false;
    }
  });
  bindPhotoSupport(adapter,manifest.stereo_observers);bindPhotoSupport(adapter,manifest.curb_observers,'sidewalk-edge');
  const binding=manifest.angular_binding,entry=adapter.entries.get(binding.layer_id),matches=[],unitMeshes=[];
  if(!entry)throw Error('Missing composite building layer');
  for(const id of binding.forbidden_default_layers)if(adapter.entries.has(id))throw Error('Old coplanar building layer must not be loaded in this candidate');
  entry.group.traverse(o=>{if(o.isMesh){if(o.name===binding.target_native_mesh)matches.push(o);else unitMeshes.push(o);}});
  if(matches.length!==1)throw Error('Exactly one retained Fifth native mesh required');
  const wingMesh=matches[0],wingMaterials=new Set(Array.isArray(wingMesh.material)?wingMesh.material:[wingMesh.material]);
  if(!unitMeshes.length||unitMeshes.some(o=>(Array.isArray(o.material)?o.material:[o.material]).some(mat=>wingMaterials.has(mat))))throw Error('New stone unit must have independent static materials');
  // Install on the single retained native wing. Never load the old Fifth GLB,
  // and never traverse the whole composite when applying its three old atlases.
  appearance=await installAngularAppearance(adapter,{group:wingMesh},manifest.angular,base);
  appearance.setMode('angular');$('appearance').value='angular';
 }
 if(saved)restoreCamera(a,saved);await installReflections();if(!saved)await waitForSortedView(a);$('reflections').textContent='车身反射：'+reflectionLabel();sync();if(saved?.playing)a.setPlaying(true);return adapter.snapshot();
 }catch(e){hideFrame('完整组合未能加载，已隐藏不完整组件。请用上方“重新加载所选场景”重试。');disposeReflections();disposeAppearance();adapter?.dispose();adapter=null;fail(e);throw e;}finally{loading=false;$('open').disabled=false;$('open').textContent=adapter?'重新加载当前组合':'重新加载所选场景';lockFrame(!adapter);controls(!!adapter);debug();}}
async function representation(kind){if(kind==='gs_only')return choose('original');if(kind==='hybrid'){if(active==='original'||active==='gaussian')return choose(manifest.default_scene);await adapter.setRepresentation('hybrid');await adapter.setSky(active==='footprint' && showSky);}else{if(!adapter)throw Error('Open scene first');await adapter.setRepresentation(kind);}sync();debug();return adapter.snapshot();}
$('open').onclick=()=>choose(active).catch(()=>{});$('gaussian').onclick=()=>choose('gaussian').catch(()=>{});$('original').onclick=()=>choose('original').catch(()=>{});$('strict').onclick=()=>choose('strict').catch(()=>{});$('footprint').onclick=()=>choose('footprint').catch(()=>{});
$('chase').onclick=()=>adapter?.app.ctl.setMode('chase');$('free').onclick=()=>adapter?.app.ctl.setMode('free');$('gs').onchange=()=>{try{adapter.setGS($('gs').checked);debug();}catch(e){fail(e);sync();}};
$('tesla').onclick=()=>{if(!adapter)return;showTesla=!showTesla;adapter.app.showCar=showTesla;adapter.app.car.visible=showTesla;$('tesla').textContent='Tesla：'+(showTesla?'显示':'隐藏');};
for(const[id,kind]of[['meshOnly','mesh_only'],['hybrid','hybrid']])$(id).onclick=async()=>{controls(false);try{await representation(kind);}catch(e){fail(e);}finally{controls(!!adapter);}};
try{const r=await fetch(new URL('/nyc-4dgs-preview/local-study/nyc-review-studio/native-hood/manifest.json',base));if(!r.ok)throw Error('Manifest HTTP '+r.status);manifest=await r.json();const query=new URLSearchParams(location.search);if(query.has('signalgs')){await selectGaussianFromQuery(manifest,fetch,query);$('gaussian').hidden=false;}active=initialNativeScene(manifest,query);$('readiness').textContent='原片 20–50 秒 · 浅蓝天空按实拍轮廓显示，轨迹外逐渐减弱。';renderLayerControls(manifest.layer_sets[active]);$('open').disabled=location.protocol==='file:'||(!!manifest.review_hold&&!manifest.research_open_allowed);if(new URLSearchParams(location.search).has('open'))queueMicrotask(()=>choose(active).catch(fail));if(location.protocol==='file:')$('state').textContent='通过既有5188本机服务打开已发布的新研究页。';}catch(e){fail(e);}
setInterval(debug,500);window.addEventListener('beforeunload',()=>{disposeContactTrial();disposeReflections();disposeAppearance();adapter?.dispose();});
window.staticRepairStudy={open:()=>choose(active),choose,get app(){return adapter?.app??null;},get adapter(){return adapter;},get appearance(){return appearance;},setAppearance(mode){if(!appearance||!['static','angular'].includes(mode))throw Error('请先打开默认修复场景');return appearance.setMode(mode);},get manifest(){return manifest;},get active(){return active;},get loading(){return loading;},setRepresentation:representation,setReflections,setReflectionMode,get reflections(){return reflections;},setContactTrial,get contactTrial(){return contactTrial?.snapshot()??{enabled:false,display_z_offset:0};}};

function disposeAppearance(){appearance?.dispose();appearance=null;}
function renderLayerControls(layers){$('layers').replaceChildren();for(const s of layers)addChoice(s.id,`${s.label} · ${originLabel(s.texture_origin)} · ${s.scope}`,on=>adapter.setMesh(s.id,on));if(active==='footprint'&&new URLSearchParams(location.search).has('survey'))for(const [key,name] of Object.entries({head:'实测双灯与楼窗',surfaces:'实测路面路缘与立面',roadside:'实拍街道设施与标牌',stores:'实拍店面招牌与门前铺装',replace:'移除旧灯重影',...(new URLSearchParams(location.search).has('layers')?{occlusion:'保护墙前设施轮廓',backdrops:'灯后楼窗实拍',curbs:'沿途实测路缘与铺装',...(new URLSearchParams(location.search).has('sequence')?{sequence:'信号灯与街景补帧',lips:'实测路缘上沿与侧面',...(new URLSearchParams(location.search).has('passage')?{brackets:'信号灯近邻曝光测深',block:'行人和车辆后方的店面与铺装',ornaments:'街角壁灯、窗框与字牌',...(new URLSearchParams(location.search).has('surround')?{surround:'过灯时的悬臂与天际线',...(new URLSearchParams(location.search).has('footway')?{footway:'货车旁的实测人行道',...(new URLSearchParams(location.search).has('frontsignal')?{frontsignal:'首帧跟车灯壳与楼窗',...(new URLSearchParams(location.search).has('mastgs')?{mastassembly:'悬臂与街角标牌实拍补层'}:{}),...(new URLSearchParams(location.search).has('cornergs')?{corner:'过街漆线与杆脚铺装'}:{}),...(new URLSearchParams(location.search).has('signfaces')?{shopSigns:'实测店招与沿街橱窗'}:{})}:{})}:{})}:{})}:{})}:{})}:{})}))addChoice('survey-'+key,name,on=>{adapter.surveyParts[key]=on;});if(active==='footprint'||(active==='gaussian'&&new URLSearchParams(location.search).has('chaseclear')))addChoice('sky','显示浅蓝天空和远楼背景',async on=>{await adapter.setSky(on);showSky=on;});}
$('appearance').onchange=()=>{try{window.staticRepairStudy.setAppearance($('appearance').value);}catch(e){fail(e);}};

$('reflections').onclick=()=>setReflections(!reflectionEnabled).catch(fail);

$('reflectionMode').onchange=()=>{try{setReflectionMode($('reflectionMode').value);}catch(e){fail(e);$('reflectionMode').value=reflectionMode;}};
