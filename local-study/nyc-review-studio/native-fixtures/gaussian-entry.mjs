const editionFolders=[
  ['mastgs','mast-scene'],['cornergs','corner-scene'],['signfaces','store-sign-scene'],
  ['crossings','crossing-scene'],['streetdetail','street-detail-scene'],['openingdetail','opening-detail-scene'],
  ['visoroptics','visor-optics-scene'],['revealstreet','revealed-street-scene'],['surfacedepth','surface-depth-scene'],
  ['cornerfixtures','corner-fixtures-scene'],['separatedhead','separated-head-scene'],['islandpaving','island-paving-scene'],
  ['signalwindows','signal-window-scene'],['sidesurfaces','side-signal-scene'],
  ['pedestriansignals','pedestrian-signal-scene'],['crosswalkscene','crosswalk-scene'],['signalhardware','signal-hardware-scene'],['disoccludedstreet','disoccluded-street-scene'],['openinggap','opening-gap-scene'],['windowbays','window-bay-scene'],['signalcontours','signal-contour-scene'],['tailsidewalk','tail-sidewalk-scene'],['housingpanels','housing-panel-scene'],['castingedges','casting-edge-scene'],['pavementedges','pavement-edge-scene'],['castingflank','casting-flank-scene'],['signalmasonry','signal-masonry-scene'],['storefrontparallax','storefront-parallax-scene'],['signalsideprofile','signal-side-profile-scene'],['visorslots','visor-slot-scene'],['streetedgeobs','street-edge-observation-scene'],['windowframes','window-frame-scene'],['pairedprofiles','paired-profile-scene'],['archmasonry','arch-masonry-scene'],['chaseclear','chase-clearance-scene'],['facadeclear','facade-clearance-scene'],['archshell','architectural-shell-scene'],['elevations','street-elevation-scene'],['observedfronts','observed-frontage-scene'],['streetvolume','street-volume-scene'],['verifiedfacades','verified-facades-scene'],['sourcemasonry','source-masonry-scene'],['glasscorner','glass-corner-scene'],['edgewalls','edge-walls-scene'],['shoppanel','shop-panel-scene'],['tiffanyfacades','tiffany-facades-scene'],['tiffanysheet','tiffany-sheet-scene']
];

export function selectGaussianScene(manifest,load=fetch,...enabled){
  const flags=new Set(editionFolders.filter((_,index)=>enabled[index]).map(([flag])=>flag));
  return selectGaussianFromQuery(manifest,load,flags);
}

export async function selectGaussianFromQuery(manifest,load,query){
  let folder='gaussian-scene';
  for(const [flag,name] of editionFolders)if(query.has(flag))folder=name;
  const response=await load(new URL('./'+folder+'/entry.json',import.meta.url));
  if(!response.ok)throw Error('Native Gaussian scene HTTP '+response.status);
  let spec=await response.json();
  let observed=null;
  let volume=null;
  let verified=null;
  let masonry=null;
  let glass=null;
  let edges=null;
  let shop=null;
  let tiffany=null;
  let sheet=null;
  if(folder==='tiffany-sheet-scene'){
    if(spec.edition!=='v243'||!spec.observedFrontages?.certifiedContours||spec.base!=='../tiffany-facades-scene/entry.json')throw Error('Incomplete billboard material edition');
    sheet=spec;
    const parent=await load(new URL('./tiffany-facades-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing calibrated scaffold predecessor');
    spec=await parent.json();
  }
  if(sheet||folder==='tiffany-facades-scene'){
    if(spec.edition!=='v242'||!spec.observedFrontages?.certifiedContours||spec.base!=='../shop-panel-scene/entry.json')throw Error('Incomplete Tiffany facade edition');
    tiffany=spec;
    const parent=await load(new URL('./shop-panel-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing shop panel predecessor');
    spec=await parent.json();
  }
  if(tiffany||folder==='shop-panel-scene'){
    if(spec.edition!=='v241'||!spec.observedFrontages?.certifiedContours||spec.base!=='../edge-walls-scene/entry.json')throw Error('Incomplete surveyed shop panel');
    shop=spec;
    const parent=await load(new URL('./edge-walls-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing street contour predecessor');
    spec=await parent.json();
  }
  if(shop||folder==='edge-walls-scene'){
    if(spec.edition!=='v240'||!spec.observedFrontages?.certifiedContours||spec.base!=='../glass-corner-scene/entry.json')throw Error('Incomplete street contour edition');
    edges=spec;
    const parent=await load(new URL('./glass-corner-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing glass facade predecessor');
    spec=await parent.json();
  }
  if(edges||folder==='glass-corner-scene'){
    if(spec.edition!=='v239'||!spec.observedFrontages?.url||spec.base!=='../source-masonry-scene/entry.json')throw Error('Incomplete glass tower edition');
    glass=spec;
    const parent=await load(new URL('./source-masonry-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing source masonry edition');
    spec=await parent.json();
  }
  if(glass||folder==='source-masonry-scene'){
    if(spec.edition!=='v238'||!spec.observedFrontages?.url||spec.base!=='../verified-facades-scene/entry.json')throw Error('Incomplete source masonry edition');
    masonry=spec;
    const parent=await load(new URL('./verified-facades-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing predecessor facade edition');
    spec=await parent.json();
  }
  if(masonry||folder==='verified-facades-scene'){
    if(spec.edition!=='v237'||!spec.observedFrontages?.url||spec.base!=='../street-volume-scene/entry.json')throw Error('Incomplete verified facade edition');
    verified=spec;
    const parent=await load(new URL('./street-volume-scene/entry.json',import.meta.url));
    if(!parent.ok)throw Error('Missing multiview facade edition');
    spec=await parent.json();
  }
  if(verified||folder==='street-volume-scene'){
    if(spec.edition!=='v236'||!spec.observedFrontages?.url||spec.base!=='../observed-frontage-scene/entry.json')throw Error('Incomplete multiview facade edition');
    volume=spec;
    const inherited=await load(new URL('./observed-frontage-scene/entry.json',import.meta.url));
    if(!inherited.ok)throw Error('Missing predecessor frontage edition');
    spec=await inherited.json();
  }
  if(volume||folder==='observed-frontage-scene'){
    if(spec.edition!=='v235'||!spec.observedFrontages?.url||spec.base!=='../street-elevation-scene/entry.json')throw Error('Incomplete observed facade edition');
    observed=spec;
    const inherited=await load(new URL('./street-elevation-scene/entry.json',import.meta.url));
    if(!inherited.ok)throw Error('Missing base elevation edition');
    spec=await inherited.json();
  }
  if(observed||folder==='street-elevation-scene'){
    const inherited=await load(new URL('./architectural-shell-scene/entry.json',import.meta.url));
    if(!inherited.ok||spec.edition!=='v234'||!spec.elevations?.url)throw Error('Incomplete elevation edition');
    spec={...await inherited.json(),edition:spec.edition,label:spec.label,elevations:spec.elevations};
  }
  if(observed)spec={...spec,edition:observed.edition,label:observed.label,observedFrontages:observed.observedFrontages};
  if(volume)spec={...spec,edition:volume.edition,label:volume.label,observedFrontages:volume.observedFrontages};
  if(verified)spec={...spec,edition:verified.edition,label:verified.label,observedFrontages:verified.observedFrontages};
  if(masonry)spec={...spec,edition:masonry.edition,label:masonry.label,observedFrontages:masonry.observedFrontages};
  const latest=sheet??tiffany??shop??edges??glass;
  if(latest)spec={...spec,edition:latest.edition,label:latest.label,observedFrontages:latest.observedFrontages};
  if(spec.count!==spec.tiles?.reduce((n,t)=>n+t.count,0)||!spec.files?.['drive.json'])throw Error('Invalid Gaussian scene descriptor');
  if(spec.photographicAssets){
    manifest.layer_sets.footprint=manifest.layer_sets.footprint.map(layer=>{
      const asset=spec.photographicAssets[layer.id];
      return asset?{...layer,asset}:layer;
    });
  }
  if(spec.architecturalLayer){
    manifest.layer_sets.footprint=[...manifest.layer_sets.footprint,spec.architecturalLayer];
  }
  manifest.scenes.footprint=spec;
  manifest.scenes.gaussian={...spec,label:'本版高斯组件',required_mesh_ids:[]};
  manifest.layer_sets.gaussian=[];
  return manifest;
}

export function initialNativeScene(manifest,query){
  return query.get('representation')==='gaussian'&&manifest.scenes.gaussian?'gaussian':manifest.default_scene;
}

export function nativeSceneReady(app,spec){
  if(app?.sceneKey!==spec.url+':'+spec.count)return false;
  if(spec.surveyCalibration&&app.tiles?.failed?.has('signal-lamps'))throw Error('Signal lamp tile failed to load');
  if(app.tiles?.failed?.has('measured-curb-faces'))throw Error('Measured curb tile failed to load');
  for(const id of spec.requiredRecoveryTiles??[])if(app.tiles?.failed?.has(id))throw Error('Street surface tile failed to load: '+id);
  const stats=app.getStats();
  if(stats.pending!==0)return false;
  if(stats.loaded===spec.count)return true;
  if(spec.tiles.some(t=>t.id==='measured-curb-faces')){
    const live=app.tiles?.live;
    return !!live?.has('nyc-environment')&&spec.tiles.reduce((n,t)=>n+(live.has(t.id)?t.count:0),0)===stats.loaded;
  }
  // The small timed lamp tile can be outside the streaming radius at the end of the street.
  return !!spec.surveyCalibration&&stats.loaded===spec.tiles.find(t=>t.id==='nyc-environment')?.count;
}
