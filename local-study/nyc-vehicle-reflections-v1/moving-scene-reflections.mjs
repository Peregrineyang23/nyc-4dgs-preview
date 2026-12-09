import {installRealPanoReflections} from './real-pano-reflections.mjs';

// Native Tesla convention: rear axle origin, x forward, y left, z up.
// EGO.centreX=1.365, body height=1.44 (contactShadow.ts). One shared IBL probe
// at 1.0 high is a deliberate body/glass compromise, not a measured optical centre.
export const DEFAULT_PROBE_LOCAL = [1.365, 0, 1.0];

export async function installMovingSceneReflections(adapter, spec, baseURL) {
  adapter.check();
  const a = adapter.app, env = a.env, config = spec.local_capture ?? {};
  const probeLocal = [...(config.probe_local ?? DEFAULT_PROBE_LOCAL)];
  if (probeLocal.length !== 3 || !probeLocal.every(Number.isFinite)) throw Error('Finite local probe offset required');
  let mode = config.mode ?? 'local';
  if (!['local', 'panorama'].includes(mode)) throw Error('Capture mode must be local or panorama');
  const group = new adapter.Group(); group.name = 'Capture-only fixed-photo repaired surfaces';
  env.scene.add(group);
  const records = new Map(), materialCopies = new Map();
  let base = null, disposed = false, prepared = null, preparedCount = 0, lastPrepareMs = 0;
  const clock = () => a.renderer.domElement.ownerDocument.defaultView.performance.now();
  const matrix = () => a.ctl.camera.matrixWorld.clone();
  const vector = () => a.ctl.camera.position.clone();
  const array = x => x?.toArray?.() ?? null;
  const textureState = t => t ? {id: t.id, version: t.version, offset: array(t.offset), repeat: array(t.repeat), center: array(t.center), rotation: t.rotation, colorSpace: t.colorSpace} : null;
  const materialState = m => ({id: m.id, version: m.version, map: textureState(m.map), alphaMap: textureState(m.alphaMap), color: array(m.color), alphaTest: m.alphaTest, side: m.side, depthTest: m.depthTest, depthWrite: m.depthWrite, transparent: m.transparent, opacity: m.opacity, vertexColors: m.vertexColors, toneMapped: m.toneMapped});
  function visibleInWorld(source) { for (let o = source; o; o = o.parent) if (!o.visible) return false; return true; }
  function centre() { a.car.root.updateWorldMatrix(true, false); return vector().fromArray(probeLocal).applyMatrix4(a.car.root.matrixWorld); }
  function scan() {
    adapter.check(); a.scene.updateMatrixWorld(true);
    const rows = [];
    for (const entry of adapter.entries.values()) entry.group.traverse(source => {
      if (!source.isMesh) return;
      if (source.isSkinnedMesh || source.isInstancedMesh || source.isBatchedMesh) throw Error('Only ordinary static repair meshes may enter the reflection capture');
      const materials = Array.isArray(source.material) ? source.material : [source.material];
      if (materials.some(m => !m.isMeshBasicMaterial || m.transparent || m.opacity !== 1 || !m.map)) throw Error('Capture requires opaque/cutout photographic MeshBasicMaterial');
      rows.push({source, entry, materials, visible: visibleInWorld(source)});
    });
    return rows.sort((x, y) => x.source.id - y.source.id);
  }
  function geometryState(g) {
    return {id: g.id, attributes: Object.entries(g.attributes).map(([key, v]) => [key, v.version, v.count]), index: g.index ? [g.index.version, g.index.count] : null, groups: g.groups, drawRange: {...g.drawRange}};
  }
  function signature() {
    if (disposed) return 'disposed';
    // A panorama-only comparison deliberately ignores the car's world location.
    if (mode === 'panorama') return JSON.stringify({mode});
    const rows = scan(), C = centre();
    return JSON.stringify({mode, probe: C.toArray(), sources: rows.map(({source, entry, materials, visible}) => ({id: source.id, layer: entry.spec.id, asset: entry.spec.asset.sha256, visible, matrix: source.matrixWorld.toArray(), geometry: geometryState(source.geometry), materials: materials.map(materialState)}))});
  }
  function fixedMaterial(source) {
    const key = JSON.stringify(materialState(source)); let record = materialCopies.get(source);
    if (!record) { record = {clone: source.clone(), key: null}; materialCopies.set(source, record); }
    if (record.key !== key) {
      record.clone.copy(source);
      // The source angular shader uses display-world positions/cameras. The
      // Y-up capture proxy must use the source's fixed photo map, not that shader.
      record.clone.onBeforeCompile = () => {};
      record.clone.customProgramCacheKey = () => 'moving-scene-fixed-photo-basic-v1';
      record.clone.userData = {reflection_fixed_photo: true};
      record.clone.name = 'Reflection fixed photo / ' + source.name;
      record.clone.needsUpdate = true; record.key = key;
    }
    return record.clone;
  }
  function prepare(context) {
    const began = clock(), rows = scan(), C = centre(), liveSources = new Set(rows.map(r => r.source));
    for (const [source, record] of records) if (!liveSources.has(source)) { group.remove(record.proxy); records.delete(source); }
    const usedMaterials = new Set(rows.flatMap(row => row.materials));
    for (const [source, record] of materialCopies) if (!usedMaterials.has(source)) { record.clone.dispose(); materialCopies.delete(source); }
    const R = matrix().makeRotationX(-Math.PI / 2), translation = matrix().makeTranslation(-C.x, -C.y, -C.z);
    const displayToCapture = R.multiply(translation);
    for (const row of rows) {
      const {source, materials, visible} = row; let record = records.get(source);
      if (!record) {
        const proxy = source.clone(false); proxy.name = 'Reflection proxy / ' + row.entry.spec.id + ' / ' + source.name;
        proxy.matrixAutoUpdate = false; proxy.frustumCulled = true;
        // Object callbacks must not retain any source-only scene modifiers.
        proxy.onBeforeRender = () => {}; proxy.onAfterRender = () => {};
        proxy.layers.mask = env.cubeCam.layers.mask;
        group.add(proxy); record = {proxy}; records.set(source, record);
      }
      record.proxy.geometry = source.geometry;
      const clones = materials.map(fixedMaterial);
      record.proxy.material = Array.isArray(source.material) ? clones : clones[0];
      record.proxy.matrix.copy(displayToCapture).multiply(source.matrixWorld);
      record.proxy.matrixWorldNeedsUpdate = true;
      record.proxy.visible = mode === 'local' && visible;
      record.entry = row.entry;
    }
    group.updateMatrixWorld(true); preparedCount++;
    prepared = {mode, probe_world: C.toArray(), car_root_world: a.car.root.matrixWorld.toArray(), signature: context.signature,
      display_to_capture: displayToCapture.toArray(), source_layers: [...new Set(rows.map(r => r.entry.spec.id))],
      proxies: rows.map(({source, entry, visible}) => {const proxy = records.get(source).proxy;return {source_layer: entry.spec.id, source_asset_sha256: entry.spec.asset.sha256, source_asset_url: entry.spec.asset.url, source_mesh: source.name, source_mesh_id: source.id, source_visible: visible, proxy_visible: proxy.visible, geometry_id: source.geometry.id, source_world_matrix: source.matrixWorld.toArray(), proxy_matrix: proxy.matrix.toArray(), source_material_ids: (Array.isArray(source.material) ? source.material : [source.material]).map(m => m.id), proxy_material_ids: (Array.isArray(proxy.material) ? proxy.material : [proxy.material]).map(m => m.id)};})};
    lastPrepareMs = clock() - began;
  }
  function cleanup() {
    if (disposed) return;
    disposed = true; env.scene.remove(group); group.clear(); records.clear();
    for (const record of materialCopies.values()) record.clone.dispose();
    materialCopies.clear(); // Shared geometry and image textures are never disposed here.
  }
  function snapshot() {
    const original = base?.snapshot() ?? {};
    const requestedProbe = disposed ? null : centre().toArray();
    return {...original, local_scene: {
      mode, applied_mode: prepared?.mode ?? null, disposed,
      probe_local: [...probeLocal], probe_world: prepared?.probe_world ?? null, requested_probe_world: requestedProbe,
      signature: prepared?.signature ?? null, requested_signature: disposed ? 'disposed' : signature(),
      proxy_mesh_count: records.size, visible_proxy_count: [...records.values()].filter(r => r.proxy.visible).length,
      source_layers: prepared?.source_layers ?? [], proxies: prepared?.proxies ?? [],
      display_to_capture: prepared?.display_to_capture ?? null, car_root_world: prepared?.car_root_world ?? null,
      capture_count: original.build_count ?? 0, prepare_count: preparedCount, last_prepare_cpu_ms: lastPrepareMs, last_native_cube_PMREM_cpu_ms: env.ms,
      native_cube_size: env.cube?.width ?? 128, native_capture_near: env.cubeCam.near ?? env.cubeCam.children[0]?.near, native_capture_far: env.cubeCam.far ?? env.cubeCam.children[0]?.far,
      material_policy: 'native cloned MeshBasicMaterial, fixed real/previously-declared repair texture; main angular shader untouched',
      shared_geometry_and_textures_owned: false, includes_GS: false, includes_ego: false,
      limitation: 'single vehicle-centred probe; finite existing mesh coverage only, ERP distant fallback, no per-surface ray tracing or newly reconstructed geometry',
    }};
  }
  const api = {
    snapshot,
    update(T) { if (!base) throw Error('Moving reflection installation incomplete'); base.update(T); return snapshot(); },
    setMode(next) { if (disposed) throw Error('Moving reflections disposed'); if (!['local', 'panorama'].includes(next)) throw Error('Unknown capture mode'); mode = next; base.update(); return snapshot(); },
    dispose() { if (base) base.dispose(); else cleanup(); },
  };
  try {
    base = await installRealPanoReflections(adapter, spec, baseURL, {captureHook: {signature, prepare, dispose: cleanup}});
    return api;
  } catch (error) { cleanup(); throw error; }
}
