import * as THREE from 'three';
import {GLTFLoader} from './lib/loaders/GLTFLoader.js';
import {skyVertexShader,skyFragmentShader} from './sky-background.mjs';

// GLTFLoader parses with isolated Three; all renderable objects are rebuilt using the
// native viewer's constructors so numeric geometry/material/texture IDs cannot collide.
export class StaticRepairAdapter {
  constructor(app, manifest, baseURL) {
    if (!app?.tiles?.group || app.environmentMesh || app.drive?.duration!==30) throw Error('Requires full30 native GS; environmentMesh route is mesh-only');
    if (!app.sceneKey?.startsWith(manifest.base_scene_url+':')) throw Error('Unexpected coordinate-world scene');
    if (app.spark.material.depthTest!==true || app.spark.material.depthWrite!==false) throw Error('Native Spark depth configuration changed');
    this.app=app;this.manifest=manifest;this.baseURL=baseURL;this.sceneKey=app.sceneKey;this.entries=new Map();this.dead=false;this.gsVisible=app.tiles.group.visible;
    this.saved={sky:app.sky.mesh.visible,apron:app.apron.mesh.visible,background:app.scene.background,hazeStrength:app.far?.hs};
    // The NYC wrapper has no photographic backdrop. Extra distance whitening
    // obscures reconstructed facade colour; keep all geometry and distance cuts.
    this.disableDistanceHaze=manifest.render_policy?.distance_haze==='off';
    if(this.disableDistanceHaze){if(!Number.isFinite(app.far?.hs))throw Error('Missing native haze control');app.far.hs=0;}
    app.sky.mesh.visible=false;app.apron.mesh.visible=false;app.scene.background=app.fogColor.clone().set('#151a20');
    this.Group=app.tiles.group.constructor;this.Mesh=app.sky.mesh.constructor;
    this.Geometry=Object.getPrototypeOf(app.sky.mesh.geometry.constructor.prototype).constructor;
    this.BasicMaterial=app.car.shadow.material.constructor;this.ShaderMaterial=app.sky.material.constructor;
    this.realm=app.renderer.domElement.ownerDocument.defaultView;
    this.textureAnchor=app.car.shadow.material.map;
    if(!this.textureAnchor?.isTexture)throw Error('Missing native texture constructor anchor');
    // Contact shadow is a DataTexture; cloning it retains isDataTexture and would
    // silently upload regular JPEG/PNG images as empty data. Use its native Texture base.
    this.Texture=Object.getPrototypeOf(this.textureAnchor.constructor.prototype).constructor;
    this.root=new this.Group();this.root.name='Evidence-constrained static repair / NOT Gaussian splats';app.scene.add(this.root);
  }
  nativeTexture(source){if(!source)return null;const texture=new this.Texture();if(!texture.isTexture||texture.isDataTexture)throw Error('Expected native regular Texture');texture.copy(source);texture.needsUpdate=true;return texture;}
  check(){if(this.dead||this.app.sceneKey!==this.sceneKey)throw Error('Adapter is detached or scene changed; do not reuse its coordinate transform');}
  async loadMesh(id) {
    this.check();if(this.entries.has(id))return this.entries.get(id);
    const spec=this.manifest.layers.find(x=>x.id===id);if(!spec)throw Error('Unlisted asset');
    const gltf=await new GLTFLoader().loadAsync(new URL(spec.asset.url,this.baseURL).href);this.check();
    const group=new this.Group();group.name=spec.label;group.matrix.fromArray(spec.matrix4_column_major);group.matrixAutoUpdate=false;group.visible=false;
    let meshes=0,triangles=0;
    const textures=new Map();const texture=t=>{if(!t)return null;if(!textures.has(t))textures.set(t,this.nativeTexture(t));return textures.get(t);};
    const convertNode=o=>{
      let node;
      if(o.isMesh){if(o.isSkinnedMesh||o.morphTargetInfluences?.length)throw Error('Only static geometry supported');
      if(!o.geometry.attributes.position||!o.geometry.attributes.uv)throw Error('Mesh requires UV coordinates');
      meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
      const convert=m=>{
        if(m.transparent||m.opacity!==1)throw Error('Translucent BLEND surfaces cannot supply reliable depth; use MASK/OPAQUE');
        if(!m.map)throw Error('Expected observed photographic texture');
        const material=new this.BasicMaterial({map:texture(m.map),alphaMap:texture(m.alphaMap),color:m.color,vertexColors:m.vertexColors,side:m.side,alphaTest:m.alphaTest>0?Math.max(.98,m.alphaTest):0,transparent:false,depthTest:true,depthWrite:true,toneMapped:false});
        if(!material.isMeshBasicMaterial)throw Error('Unexpected native material constructor');
        material.name='Observed surface depth / '+m.name;return material;
      };
      const geometry=new this.Geometry();if(!geometry.isBufferGeometry)throw Error('Unexpected native geometry constructor');geometry.copy(o.geometry);
      // WebGLAttributes uses iframe-realm instanceof TypedArray, so copying the
      // geometry object alone is insufficient across a same-origin iframe.
      for(const attr of [...Object.values(geometry.attributes),geometry.index].filter(Boolean)){
        const ArrayType=this.realm[attr.array.constructor.name];if(typeof ArrayType!=='function')throw Error('Unsupported typed-array realm');
        attr.array=new ArrayType(attr.array);attr.needsUpdate=true;
      }
      node=new this.Mesh(geometry,Array.isArray(o.material)?o.material.map(convert):convert(o.material));node.renderOrder=0;node.frustumCulled=true;
      }else node=new this.Group();
      node.name=o.name;node.position.copy(o.position);node.quaternion.copy(o.quaternion);node.scale.copy(o.scale);node.matrix.copy(o.matrix);node.matrixAutoUpdate=o.matrixAutoUpdate;for(const child of o.children)node.add(convertNode(child));return node;
    };
    const nativeScene=convertNode(gltf.scene);
    if(!meshes)throw Error('GLB contains no mesh');group.add(nativeScene);this.root.add(group);
    const entry={spec,group,meshes,triangles};this.entries.set(id,entry);return entry;
  }
  async setMesh(id,on){this.check();if(!on&&this.app.tiles.group.visible&&this.manifest.required_mesh_ids?.includes(id))throw Error('修复 GS 已替换对应道路点，显示 GS 时必须保留道路网格；请切换原 GS 作对照');const e=await this.loadMesh(id);e.group.visible=!!on;return this.snapshot();}
  async setRepresentation(kind){this.check();if(!['gs_only','mesh_only','hybrid'].includes(kind))throw Error('Unknown representation');if(kind==='gs_only'&&this.manifest.required_mesh_ids?.length)throw Error('Incomplete GS component: use original scene for GS-only comparison');if(kind!=='gs_only')for(const layer of this.manifest.layers)await this.loadMesh(layer.id);this.app.tiles.group.visible=kind!=='mesh_only';for(const e of this.entries.values())e.group.visible=kind!=='gs_only';if(this.sky)this.sky.mesh.visible=false;return this.snapshot();}
  setGS(on){this.check();if(on&&this.manifest.required_mesh_ids?.some(id=>!this.entries.get(id)?.group.visible))throw Error('Paired road mesh is required before showing repaired GS');this.app.tiles.group.visible=!!on;return this.snapshot();}
  async loadSky(){
    this.check();if(this.sky)return this.sky;const spec=this.manifest.sky;if(!spec)throw Error('No observed sky asset supplied');
    const parsedTexture=await new THREE.TextureLoader().loadAsync(new URL(spec.asset.url,this.baseURL).href);this.check();
    const texture=this.nativeTexture(parsedTexture);parsedTexture.dispose();
    texture.colorSpace=THREE.NoColorSpace;texture.wrapS=THREE.RepeatWrapping;
    const material=new this.ShaderMaterial({
      uniforms:{pano:{value:texture},yaw:{value:spec.yaw_rad},uSign:{value:spec.direction_u_sign??-1},lowerBlendRad:{value:spec.transition.lower_blend_deg*Math.PI/180},groundColour:{value:spec.transition.ground_rgb_display}},
      vertexShader:skyVertexShader,
      fragmentShader:skyFragmentShader,
      side:THREE.BackSide,transparent:false,depthTest:false,depthWrite:false,toneMapped:false
    });
    const mesh=new this.Mesh(this.app.sky.mesh.geometry.clone(),material);mesh.name='Infinite directional sky / 2D background, NOT recovered geometry';mesh.frustumCulled=false;mesh.renderOrder=-1000;mesh.visible=false;
    // The shader uses only mat3(viewMatrix). Translation cannot create sky parallax; no giant world-space building shell.
    this.root.add(mesh);this.sky={mesh,texture,spec};return this.sky;
  }
  async setSky(on){this.check();if(!on&&!this.sky)return this.snapshot();const s=await this.loadSky();s.mesh.visible=!!on;return this.snapshot();}
  snapshot(){return{scene:this.sceneKey,gs_visible:this.app.tiles.group.visible,static_meshes:[...this.entries.values()].map(e=>({id:e.spec.id,visible:e.group.visible,meshes:e.meshes,triangles:e.triangles,representation:e.spec.kind,texture_origin:e.spec.texture_origin})),sky_visible:!!this.sky?.mesh.visible,sky_representation:'infinite_direction_background',sky_writes_depth:false,mesh_depth_policy:'opaque/cutout depth prepass through ordinary Three opaque queue; splat center-depth approximation retained',runtime_verified:false};}
  dispose(){if(this.dead)return;this.dead=true;this.app.scene.remove(this.root);if(this.app.sceneKey===this.sceneKey){this.app.tiles.group.visible=this.gsVisible;this.app.sky.mesh.visible=this.saved.sky;this.app.apron.mesh.visible=this.saved.apron;this.app.scene.background=this.saved.background;if(this.disableDistanceHaze)this.app.far.hs=this.saved.hazeStrength;}const materials=new Set(),textures=new Set();this.root.traverse(o=>{if(!o.isMesh)return;o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const x of Object.values(m))if(x?.isTexture)textures.add(x);}});if(this.sky)textures.add(this.sky.texture);for(const m of materials)m.dispose();for(const t of textures)t.dispose();this.root.clear();}
}
