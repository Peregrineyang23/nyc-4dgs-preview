import {Panorama} from './panorama.mjs';
import {focusOpeningSignal} from './chase-focus.mjs';
import {sampleSurveyMount} from './survey-mount.mjs';
import {tr,english,switchLanguage} from './language.mjs';
const $ = id => document.getElementById(id);
const source = $('sourceVideo'), scene = $('sceneVideo'), stage = $('stage');
const qs = new URLSearchParams(location.search);
let requestedGaussian=qs.get('representation')==='gaussian';
const currentTesla='v243';
const teslaEditions=new Set(['v180','v191','v192',currentTesla,'v193','v194','v195','v196','v197','v198','v199','v200','v201','v202','v203','v204','v205','v206','v207','v208','v209','v210','v211','v212','v213','v214','v215','v216','v217','v218','v219','v220','v221','v222','v223','v224','v225','v226','v227','v228','v229','v230','v231','v232','v233','v235','v236','v237','v238','v239','v240','v241','v242','v243']);
let catalog=[], selected, layout='split', t=0, playing=false, loop=false, featured=true, serial=0, frame, nativeApp, lastPoll=0;
let seeking=false, layerKey='', nativeError=false, nativeStart=0, pendingNative=false;
const native = () => selected?.kind==='native';
let releaseHood;
let signalRequested=false,releaseSignal;
function clearSignal(){signalRequested=false;releaseSignal?.();releaseSignal=undefined;}
let sourcePts=[];
function sourceFramePts(mediaTime){
  const frame=Math.min(sourcePts.length-1,Math.max(0,Math.round(mediaTime*24)));
  return sourcePts[frame];
}
function routeAtFrame(mediaTime){
  if(!sourcePts.length)return mediaTime;
  return 30*(sourceFramePts(mediaTime)-sourcePts[0])/(sourcePts.at(-1)-sourcePts[0]);
}
let pairedSourceMs=20020;
function seekSourceFrame(time){
  pairedSourceMs=sourceFramePts(time)??(20020+time*1000);
  nativeApp?.seek(routeAtFrame(time));
}
function seekNative(time){
  if(layout==='split')seekSourceFrame(Math.floor(time*24)/24);
  else nativeApp?.seek(time);
}
const body=new Image();
let viewTimer;
function shareView(other,view){
  other.set(view);clearTimeout(viewTimer);viewTimer=setTimeout(updateUrl,180);
}
const left=new Panorama($('sourceSphere'),source,v=>shareView(right,v));
const right=new Panorama($('sceneSphere'),scene,v=>shareView(left,v),body);
left.onframe=time=>{
  if(!source.seeking&&layout==='split'&&nativeApp)seekSourceFrame(time);
};
body.src=new URL('./media/tesla-mount.webp',import.meta.url);
left.reset();right.reset();
function restoreView(value){
  if(!value)return;
  const fields=value.split(',');
  if(fields.length!==3||fields.some(x=>!x.trim()||!Number.isFinite(Number(x))))return;
  const [yaw,pitch,fov]=fields.map(Number);
  left.set({yaw,pitch,fov});right.set(left.view);
}
restoreView(qs.get('view'));
const study = () => frame?.contentWindow?.staticRepairStudy;
const child = id => frame?.contentDocument?.getElementById(id);
const clock = (seconds,digits=1) => '00:'+Math.min(59.999,Math.max(0,seconds)).toFixed(digits).padStart(3+digits,'0');
const label = item => item.number ? 'V'+item.number+' · '+tr(item.title) : tr(item.title);
const media = name => new URL('./media/'+name,location.href).href;
let warning='',loadText='',loadRetry=false;
function warn(text=''){ warning=text;$('status').textContent=tr(text); }
function nav(){
  const name=['preview','skill','methods','history'].includes(location.hash.slice(1))?location.hash.slice(1):'preview';
  for(const page of document.querySelectorAll('.page')) page.hidden=page.id!==name;
  for(const a of document.querySelectorAll('nav a')) {
    if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  if(name!=='preview')pause();
  else if(selected){
    syncSource();
    if(layout!=='source'&&pendingNative)mountNative();
  }
}
function updateUrl(){
  if(!selected)return;
  const u=new URL(location.href);u.searchParams.set('version',selected.id);u.searchParams.set('at',t.toFixed(2));
  if(requestedGaussian&&selected.gaussianComponent)u.searchParams.set('representation','gaussian');
  else u.searchParams.delete('representation');
  if(signalRequested)u.searchParams.set('focus','signal');else u.searchParams.delete('focus');
  const {yaw,pitch,fov}=left.view;
  if(yaw||pitch||fov!==90)u.searchParams.set('view',[yaw,pitch,fov].map(x=>Number(x.toFixed(2))).join(','));
  else u.searchParams.delete('view');
  u.searchParams.set('layout',layout);u.searchParams.delete('open');history.replaceState(null,'',u);
}
function paintTime(){
  const pts=layout==='split'&&sourcePts.length?sourceFramePts(Math.floor(t*24)/24)/1000:20.020+t*(29.997/30);
  $('clock').value=clock(t);$('sourceTime').textContent=clock(pts,3);
  if(!seeking)$('scrub').value=t;
  $('play').textContent=playing?'Ⅱ':'▶';$('play').setAttribute('aria-label',tr(playing?'暂停':'播放'));
}
function pause(){
  playing=false;source.pause();scene.pause();source.playbackRate=scene.playbackRate=1;nativeApp?.setPlaying(false);paintTime();
}
function seekVideo(v,time,threshold=.016){
  if(v.readyState>=1 && Math.abs(v.currentTime-time)>threshold) v.currentTime=Math.min(time,v.duration||30);
}
function seek(time,write=true){
  t=Math.min(30,Math.max(0,Number(time)||0));
  if(t>0&&signalRequested)clearSignal();
  seekVideo(source,t);if(!native())seekVideo(scene,t);
  seekNative(t);paintTime();if(write)updateUrl();
}
function activeVideos(){
  return [layout!=='scene'&&source,layout!=='source'&&!native()&&scene].filter(Boolean);
}
async function play(){
  if(signalRequested){clearSignal();updateUrl()}
  if(native()&&layout!=='source'&&!nativeApp){warn('请等待原生场景就绪，或先切换到原片。');return}
  const generation=serial;
  if(t>=29.95)seek(0);
  playing=true;warn();paintTime();
  try{
    for(const v of activeVideos())seekVideo(v,t);
    if(native()&&layout==='scene')nativeApp.setPlaying(true);
    await Promise.all(activeVideos().map(v=>v.play()));
  }catch(e){if(generation===serial&&playing){pause();warn('播放未能开始，请再次点击播放。')}}
}
function setLayout(next,write=true){
  if(next!=='scene')clearSignal();
  pause();layout=next;stage.classList.toggle('split',next==='split');
  syncSource();syncHoodCamera();
  $('sourcePane').hidden=next==='scene';$('scenePane').hidden=next==='source';
  $('sourceChoice').hidden=!native()||next!=='source';
  const split=next==='split';
  left.enable((split||!native()||$('sourceMode').value==='360')&&next!=='scene');
  right.enable(split||(!native()&&next==='scene'));
  $('sceneSphere').classList.toggle('native-input',native()&&split);
  $('orbitTools').hidden=!left.active&&!right.active;
  $('linked').hidden=!left.active||!right.active;
  $('teslaScene').setAttribute('aria-pressed',String(teslaEditions.has(selected?.id)&&next==='scene'));
  $('openingCompare').setAttribute('aria-pressed',String(split));
  for(const b of $('layouts').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.layout===next));
  describe();
  if(next!=='source'&&pendingNative&&!$('preview').hidden)mountNative();
  seek(t,write);
}
function syncSource(){
  if($('preview').hidden)return;
  const flat=native()&&layout!=='split'&&$('sourceMode').value==='front';source.poster=media(flat?'source-start.webp':'panorama.webp');
  const src=media(flat?'source-front.mp4':'source-360.mp4');if(source.src!==src)source.src=src;$('sourceCaption').textContent=tr(flat?'原片 · 前向':'原片 · 360° 环视');
}
function nativeState(text,retry=false){
  loadText=text;loadRetry=retry;
  const box=$('loadState');box.replaceChildren();box.hidden=!text;
  if(!text)return;
  const message=document.createElement('span');message.textContent=tr(text);box.append(message);
  if(retry){const b=document.createElement('button');b.textContent=tr('重新载入');b.onclick=()=>select(selected,t);box.append(b)}
}
function enableNative(on){
  for(const id of ['camera','representation','car','gs','nativeSky'])$(id).disabled=!on;
  if(layout==='split'){$('camera').disabled=true;$('car').disabled=true}
}
function syncHoodCamera(){
  if(!nativeApp||layout!=='split'){
    releaseHood?.();releaseHood=undefined;return;
  }
  if(releaseHood)return;
  const app=nativeApp,ctl=app.ctl,cam=ctl.camera,root=app.car.root;
  const previousUpdate=ctl.update,mode=ctl.mode,wasVisible=app.showCar;
  const rotation=cam.matrix.clone(),rightAxis=cam.position.clone(),up=rightAxis.clone(),back=up.clone();
  const mountOrientation=cam.quaternion.clone();
  const surveyKeys=study()?.manifest?.scenes?.footprint?.surveyCalibration?.keys;
  const nextOrientation=cam.quaternion.clone();
  const freeLook=[ctl.freePos.clone(),ctl.freeYaw,ctl.freePitch],orbit=ctl.orbit;
  ctl.setMode('free');
  if(!wasVisible)child('tesla')?.click();
  ctl.update=function(_dt,_state,_rig,aspect){
    const view=left.view, yaw=view.yaw*Math.PI/180, pitch=view.pitch*Math.PI/180;
    const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    // Tesla local +X is forward, -Y is right. Mount fitted to the source-car outline.
    if(surveyKeys){
      sampleSurveyMount(surveyKeys,pairedSourceMs,cam.position,mountOrientation,nextOrientation);
    }else{
      root.updateWorldMatrix(true,false);
      cam.position.set(.90,0,1.85).applyMatrix4(root.matrixWorld);
      root.getWorldQuaternion(mountOrientation);
    }
    rightAxis.set(-s,-c,0);up.set(-c*sp,s*sp,cp);back.set(-c*cp,s*cp,-sp);
    rotation.makeBasis(rightAxis,up,back);
    cam.quaternion.setFromRotationMatrix(rotation).premultiply(mountOrientation);
    cam.aspect=aspect;cam.fov=view.fov;cam.near=.05;
    cam.updateProjectionMatrix();cam.updateMatrixWorld();
  };
  releaseHood=()=>{
    delete ctl.update;
    if(ctl.update!==previousUpdate)ctl.update=previousUpdate;
    ctl.setMode(mode);
    if(mode==='free'){ctl.freePos.copy(freeLook[0]);ctl.freeYaw=freeLook[1];ctl.freePitch=freeLook[2]}
    if(mode==='chase'&&(orbit.az||orbit.el||orbit.zoom!==1))ctl.setOrbit(orbit.az*180/Math.PI,orbit.el*180/Math.PI,orbit.zoom);
    if(!wasVisible&&app.showCar)child('tesla')?.click();
  };
}
function mountNative(){
  pendingNative=false;nativeStart=performance.now();nativeError=false;
  const u=new URL(selected.path,location.href);u.searchParams.set('native','1');u.searchParams.set('open','1');u.searchParams.set('at',String(t));
  if(requestedGaussian&&selected.gaussianComponent)u.searchParams.set('representation','gaussian');
  frame=document.createElement('iframe');frame.title=label(selected);frame.allowFullscreen=true;
  frame.addEventListener('load',()=>{
    const doc=frame?.contentDocument;if(!doc)return;
    const css=doc.createElement('style');
    css.textContent='html,body{height:100%!important;width:100%!important;margin:0!important;padding:0!important;max-width:none!important;overflow:hidden!important}body>:not(#host){display:none!important}#host,#host iframe{position:absolute!important;inset:0;width:100%!important;height:100%!important;min-height:0!important;margin:0!important;border:0!important}';
    doc.head.append(css);
  },{once:true});
  frame.src=u.href;$('nativeHost').append(frame);nativeState('正在载入原生场景…');
}
function describe(){
  const item=selected;if(!item)return;
  $('versionFlag').textContent=tr(item.status)+' · '+tr(native()?'原生交互':'录制实验');
  $('versionTitle').textContent=label(item);
  const comparison=$('photoComparison');
  comparison.hidden=!item.comparison;
  if(item.comparison)comparison.href=new URL(item.comparison,location.href);
  else comparison.removeAttribute('href');
  comparison.textContent=tr('实拍与重建静态对照 ↗');
  $('versionNote').textContent=tr(item.note||(native()?'30 秒轨迹，可检查高斯组件、静态网格与相机视角。':''));
  $('sceneCaption').textContent=native()&&layout!=='split'?item.id.toUpperCase()+' · '+tr('原生场景'):tr('重建 · Tesla 车头');
  $('syncNote').textContent=tr(layout==='split'?'左右共用朝向、俯仰、视场角和路线时间。':'路线起点对应原片 20.020 秒，终点对应 50.017 秒。');
}
function select(item,time=t,write=true){
  clearSignal();$('signalFocus').hidden=!item.chaseFocus;
  const component=$('representation').querySelector('option[value="gaussian"]');
  component.hidden=component.disabled=!item.gaussianComponent;
  releaseHood?.();releaseHood=undefined;
  serial++;pause();warn();frame?.remove();frame=undefined;nativeApp=undefined;layerKey='';nativeError=false;pendingNative=false;
  selected=item;t=time;$('nativeSettings').hidden=!native();$('repairPanel').hidden=!['opening','before'].includes(item.id);$('repair').checked=item.id==='opening';
  $('representation').value=requestedGaussian&&selected.gaussianComponent?'gaussian':'hybrid';$('nativeSkyRow').hidden=true;enableNative(false);nativeState('');$('layerList').replaceChildren();$('layerCount').textContent='';
  scene.hidden=native();
  if(native()){
    scene.removeAttribute('src');scene.load();
    const nativeUrl=new URL(item.path,location.href);nativeUrl.searchParams.set('native','1');nativeUrl.searchParams.set('open','1');$('nativeLink').href=nativeUrl;
    if(!item.allowed){nativeError=true;nativeState('此版本仍待资产复核。可以查看原片或选择其他版本。')}
    else pendingNative=true;
  }else{
    const revision=item.revision?'?rev='+encodeURIComponent(item.revision):'';
    scene.poster=media(item.file+'-360.webp')+revision;scene.src=media(item.file+'-360.mp4')+revision;
  }
  setLayout(layout,write);
}
function inspectNative(){
  if(!native()||!frame||nativeError)return;
  const s=study(),app=s?.app;
  if(!app||s.loading){
    const failure=child('state');
    if(failure?.classList.contains('error')||performance.now()-nativeStart>150000&&!app){
      nativeState(failure?.classList.contains('error')?failure.textContent:'原生场景响应超时。',true);nativeError=true;enableNative(false);
    }else if(!s?.loading && !nativeApp && $('loadState').hidden)nativeState('正在载入原生场景…');
    if(s?.loading)enableNative(false);
    return;
  }
  if(app!==nativeApp){
    releaseSignal?.();releaseSignal=undefined;
    releaseHood?.();releaseHood=undefined;
    nativeApp=app;nativeApp.setPlaying(false);seekNative(t);nativeState('');
    const hud=frame.contentDocument.querySelector('#host iframe')?.contentDocument?.querySelector('.hud');if(hud)hud.hidden=true;
  }
  syncHoodCamera();
  if(signalRequested&&!releaseSignal&&selected.chaseFocus&&layout==='scene')releaseSignal=focusOpeningSignal(app.ctl,selected.chaseFocus);
  enableNative(true);
  $('camera').value=releaseSignal?'signal':releaseHood?'hood':app.ctl.mode==='free'?'free':'chase';$('car').checked=!!app.showCar;$('gs').checked=!!child('gs')?.checked;
  const outerLayers=[...(frame.contentDocument.querySelectorAll('#layers input'))];
  const sky=outerLayers.find(x=>x.dataset.layer==='sky');
  $('nativeSkyRow').hidden=!sky;if(sky){$('nativeSky').checked=sky.checked;$('nativeSky').disabled=sky.disabled}
  const key=selected.id+':'+s.active+':'+outerLayers.map(x=>x.dataset.layer).join('|');
  if(key!==layerKey){
    layerKey=key;$('layerList').replaceChildren();$('layerCount').textContent=outerLayers.length;
    const groups=new Map();
    for(const x of outerLayers){
      const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.dataset.link=x.dataset.layer;
      c.onchange=()=>{if(!x.disabled&&c.checked!==x.checked)x.click();inspectNative()};
      const name=x.parentElement.textContent.trim().split(' · ').slice(0,2).join(' · ');
      const group=/天空|天际|sky|horizon/i.test(name+' '+x.dataset.layer)?'天空与背景':/路面|路缘|路口|道路|人行|斑马|ground|road|curb|pavement|crossing/i.test(name+' '+x.dataset.layer)?'道路与路缘':/楼|建筑|屋顶|立面|窗|facade|roof|building/i.test(name+' '+x.dataset.layer)?'建筑与屋顶':'街道设施与其他';
      if(!groups.has(group)){const section=document.createElement('details'),heading=document.createElement('summary');heading.textContent=tr(group);section.append(heading);groups.set(group,section);$('layerList').append(section)}
      const translated=tr(name);
      l.append(c,document.createTextNode(english&&translated===name?x.dataset.layer.replace(/[-_]/g,' '):translated));groups.get(group).append(l);
    }
  }
  const inputs=new Map(outerLayers.map(x=>[x.dataset.layer,x]));
  for(const c of $('layerList').querySelectorAll('input')){const x=inputs.get(c.dataset.link);c.checked=x.checked;c.disabled=x.disabled}
  if(s.active==='gaussian')$('representation').value='gaussian';
  else if($('representation').value!=='meshOnly'&&s.active==='original')$('representation').value='original';
}
function tick(now){
  if(now-lastPoll>500){inspectNative();lastPoll=now}
  if(!$('preview').hidden){left.render();right.render()}
  if(playing && !seeking){
    const useApp=native()&&layout==='scene'&&nativeApp;
    const master=layout==='scene'?scene:source;
    t=Math.min(30,useApp?nativeApp.getStats().T:master.currentTime);
    if(layout==='split'&&nativeApp&&!source.requestVideoFrameCallback)seekNative(t);
    if(layout==='split'&&!native()&&scene.readyState>=2&&!scene.seeking){
      const delta=scene.currentTime-t;
      if(Math.abs(delta)>.08)seekVideo(scene,t);
      scene.playbackRate=Math.abs(delta)<.025?1:Math.max(.94,Math.min(1.06,1-delta*.6));
    }
    if(t>=29.98||(useApp?!nativeApp.playing&&t>29.9:master.ended)){
      pause();seek(30);if(loop)play();
    }else paintTime();
  }
  requestAnimationFrame(tick);
}
function renderCatalog(){
  const needle=$('query').value.trim().toLowerCase(),kind=$('kind').value;
  const items=catalog.filter(e=>(!featured||e.featured)&&(kind==='all'||kind===e.kind)&&(!needle||[e.id,e.number,e.title,e.group,e.status,tr(e.title),tr(e.group),tr(e.status)].join(' ').toLowerCase().includes(needle)));
  $('found').value=items.length+(english?(items.length===1?' version':' versions'):' 个版本');$('featured').setAttribute('aria-pressed',featured);$('allVersions').setAttribute('aria-pressed',!featured);
  const list=$('catalogList');list.replaceChildren();
  if(!items.length){const p=document.createElement('p');p.className='empty';p.textContent=tr('没有匹配版本。请清除搜索或更改类型。');list.append(p);return}
  const groups=new Map();for(const item of items){if(!groups.has(item.group))groups.set(item.group,[]);groups.get(item.group).push(item)}
  for(const [group,rows] of groups){
    const details=document.createElement('details'),caption=document.createElement('summary');caption.textContent=tr(group)+' · '+rows.length;
    details.open=featured||!!needle||rows.some(it=>it===selected);details.append(caption);
    for(const item of rows){
      const b=document.createElement('button');b.className='entry';b.setAttribute('aria-current',item===selected);
      const title=document.createElement('span'),flag=document.createElement('small');title.textContent=label(item);flag.textContent=tr(item.status);b.append(title,flag);
      b.onclick=()=>{$('library').close();if(item!==selected)select(item);};details.append(b);
    }list.append(details);
  }
}
$('browse').onclick=()=>{renderCatalog();$('library').showModal();$('query').focus()};
$('closeLibrary').onclick=()=>$('library').close();$('library').onclick=e=>{if(e.target!==$('library'))return;const r=$('library').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('library').close()};
$('query').oninput=()=>{if($('query').value.trim())featured=false;renderCatalog()};$('kind').onchange=renderCatalog;
$('featured').onclick=()=>{featured=true;renderCatalog()};$('allVersions').onclick=()=>{featured=false;renderCatalog()};
$('play').onclick=()=>playing?pause():play();$('loop').onclick=()=>{loop=!loop;$('loop').setAttribute('aria-pressed',loop)};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('player').requestFullscreen()}catch{warn('当前浏览器无法进入全屏。')}};
function fullscreenLabel(){const on=document.fullscreenElement===$('player');$('full').textContent=tr(on?'⛶ 退出全屏':'⛶ 全屏');$('full').setAttribute('aria-label',tr(on?'退出全屏':'全屏预览'))}
document.addEventListener('fullscreenchange',fullscreenLabel);
$('language').onclick=()=>{
  switchLanguage();describe();syncSource();paintTime();fullscreenLabel();warn(warning);nativeState(loadText,loadRetry);
  layerKey='';inspectNative();if($('library').open)renderCatalog();
};
$('teslaScene').onclick=()=>{
  clearSignal();
  if(teslaEditions.has(selected?.id)&&!nativeError){
    setLayout('scene');
    if(nativeApp){nativeApp.ctl.setMode('chase');if(!nativeApp.showCar)child('tesla')?.click();inspectNative()}
  }else{layout='scene';select(catalog.find(item=>item.id===currentTesla)||catalog.find(item=>item.id==='v180'),t)}
};
function showComparison(){
  if(native()&&layout==='scene')left.reset(true);
  setLayout('split');
}
$('openingCompare').onclick=showComparison;
$('labels').onchange=()=>stage.classList.toggle('no-labels',!$('labels').checked);
$('repair').onchange=()=>select(catalog.find(item=>item.id===($('repair').checked?'opening':'before')),t);
$('nativeSky').onchange=()=>{const input=frame?.contentDocument.querySelector('#layers input[data-layer="sky"]');if(input&&!input.disabled&&input.checked!==$('nativeSky').checked)input.click()};
$('sourceMode').onchange=()=>{pause();syncSource();setLayout(layout)};
$('resetLook').onclick=()=>{left.reset();right.reset();updateUrl()};
$('camera').onchange=()=>{
  const mode=$('camera').value;clearSignal();
  if(mode==='signal'&&selected?.chaseFocus){pause();seek(0,false);signalRequested=true;inspectNative();}
  else child(mode)?.click();
  updateUrl();
};
$('car').onchange=()=>child('tesla')?.click();$('gs').onchange=()=>{const c=child('gs');if(c&&c.checked!==$('gs').checked)c.click()};
$('representation').onchange=()=>{const action=child($('representation').value);if(action&&!action.disabled){pause();requestedGaussian=$('representation').value==='gaussian';action.click();updateUrl()}};
$('scrub').oninput=e=>{seeking=true;pause();seek(e.target.value,false)};$('scrub').onchange=()=>{seeking=false;updateUrl()};
for(const el of document.querySelectorAll('[data-time]'))el.onclick=()=>{pause();seek(el.dataset.time)};
for(const el of document.querySelectorAll('[data-layout]'))el.onclick=()=>el.dataset.layout==='split'?showComparison():setLayout(el.dataset.layout);
for(const el of document.querySelectorAll('[data-open]'))el.onclick=()=>{
  const item=catalog.find(it=>it.id===el.dataset.open);
  if(item){layout=item.kind==='movie'?'split':'scene';location.hash='preview';restoreView(el.dataset.view);select(item,Number(el.dataset.at)||0)}
};
for(const v of [source,scene]){
  v.onloadedmetadata=()=>seekVideo(v,t);
  v.onerror=()=>{if(v.hasAttribute('src')){pause();warn('视频未能载入。请刷新页面重试。')}};
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
window.addEventListener('hashchange',nav);
try{
  const res=await fetch('./catalog.json');if(!res.ok)throw Error('catalog');
  catalog=await res.json();
  if(catalog.some(e=>e.id==='v180')&&qs.get('edition')==='archive'){
    const archive=catalog.find(e=>e.id==='v180');
    archive.path='../nyc-static-corridor-v180/index.html';
    archive.note='车道清理前的 V180 原生场景。';
  }
  const pts=await fetch('./media/source-pts.json');
  if(pts.ok)sourcePts=await pts.json();
  const defaultId=currentTesla;
  const first=catalog.find(e=>e.id===qs.get('version'))||catalog.find(e=>e.id===defaultId)||catalog.find(e=>e.id==='v180');
  layout=['scene','split','source'].includes(qs.get('layout'))?qs.get('layout'):first.kind==='native'?'scene':'split';
  const initial=qs.get('at')==='end'?30:Math.max(0,Math.min(30,Number(qs.get('at'))||0));
  nav();select(first,initial);
  if(qs.get('focus')==='signal'&&first.chaseFocus&&layout==='scene'&&initial===0){signalRequested=true;updateUrl()}
  nav();requestAnimationFrame(tick);
}catch{warn('版本目录加载失败。请刷新页面重试。')}
