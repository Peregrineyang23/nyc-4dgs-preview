import * as THREE from 'three';

// Independent IBL experiment. No scene geometry, car PBR values, or camera controls change.
export const realPanoVertexShader = `
varying vec3 realWorldDirection;
void main() {
  // Existing CarEnvironment dome is Z-up locally and rotated -PI/2 for its Y-up cube.
  realWorldDirection = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
export const realPanoFragmentShader = `
uniform sampler2D realProbe0;
uniform sampler2D realProbe1;
uniform mat4 realWorldToERP0;
uniform mat4 realWorldToERP1;
uniform vec3 realRoad0;
uniform vec3 realRoad1;
uniform float realMix;
varying vec3 realWorldDirection;
const float PI = 3.141592653589793;
vec3 exactSRGBDecode(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045)));
}
vec2 erpUV(vec3 direction, mat4 worldToERP) {
  vec3 p = normalize((worldToERP * vec4(direction, 0.0)).xyz);
  return vec2(0.5 + atan(p.x, p.z) / (2.0 * PI), 0.5 + asin(clamp(p.y, -1.0, 1.0)) / PI);
}
void main() {
  vec3 d = normalize(realWorldDirection);
  vec3 a = exactSRGBDecode(texture2D(realProbe0, erpUV(d, realWorldToERP0)).rgb);
  vec3 b = exactSRGBDecode(texture2D(realProbe1, erpUV(d, realWorldToERP1)).rgb);
  vec3 road = mix(exactSRGBDecode(realRoad0), exactSRGBDecode(realRoad1), realMix);
  // Measured pose, approximate IBL nadir replacement: not recovered ground geometry.
  float keepPhoto = smoothstep(-0.6427876096865394, -0.3420201433256687, d.z);
  gl_FragColor = vec4(mix(road, mix(a, b, realMix), keepPhoto), 1.0);
}`;

export function probeBracket(probes, T) {
  if (!Number.isFinite(T)) throw Error('Reflection time must be finite');
  const t = Math.max(probes[0].T, Math.min(probes.at(-1).T, T));
  let i = 0; while (i + 1 < probes.length - 1 && probes[i + 1].T <= t) i++;
  const j = i + 1, weight = (t - probes[i].T) / (probes[j].T - probes[i].T);
  return {i, j, T: t, weight};
}

function checkedSpec(spec, duration) {
  if (!spec || !Array.isArray(spec.probes) || spec.probes.length < 2) throw Error('At least two real panorama probes required');
  const probes = spec.probes.map((p, i) => {
    const matrix = p.world_to_erp_column_major, road = p.road_colour_srgb;
    if (!Number.isFinite(p.T) || i > 0 && p.T <= spec.probes[i - 1].T) throw Error('Probe times must be finite and strictly increasing');
    if (typeof (p.url ?? p.asset?.url) !== 'string' || !(p.url ?? p.asset?.url)) throw Error('Probe URL missing');
    if (!Array.isArray(matrix) || matrix.length !== 16 || !matrix.every(Number.isFinite)) throw Error('Expected finite column-major world-to-ERP matrix');
    if (Math.max(Math.abs(matrix[3]), Math.abs(matrix[7]), Math.abs(matrix[11]), Math.abs(matrix[15] - 1)) > 1e-6) throw Error('Expected affine world-to-ERP transform');
    const columns = [0, 1, 2].map(k => matrix.slice(k * 4, k * 4 + 3));
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++)
      if (Math.abs(columns[a].reduce((s, x, k) => s + x * columns[b][k], 0) - Number(a === b)) > 0.002) throw Error('World-to-ERP rotation must be orthonormal; no scale/shear');
    if (!Array.isArray(road) || road.length !== 3 || !road.every(x => Number.isFinite(x) && x >= 0 && x <= 1)) throw Error('Expected road colour in sRGB [0,1]');
    return {...p, url: p.url ?? p.asset.url, world_to_erp_column_major: [...matrix], road_colour_srgb: [...road]};
  });
  // Frame timestamps differ slightly from route endpoints; clamp only this <=100 ms mismatch.
  if (probes[0].T > 0.1 || probes.at(-1).T < duration - 0.1) throw Error('Probe times must cover drive within 100 ms endpoint tolerance');
  const maxHz = spec.max_hz ?? spec.update_hz ?? 4, cacheSize = spec.cache_size ?? 4;
  if (!(maxHz > 0 && maxHz <= 4) || !Number.isFinite(maxHz)) throw Error('PMREM rate must be in (0,4] Hz');
  if (cacheSize !== 4) throw Error('This bounded experiment uses exactly four cache slots');
  return {probes, maxHz, cacheSize};
}

export async function installRealPanoReflections(adapter, spec, baseURL, options = {}) {
  adapter.check();
  const a = adapter.app, env = a.env, mat = env?.mat, sceneKey = a.sceneKey;
  if (!mat?.isShaderMaterial || !env.scene || !env.cubeCam || !env.pmrem || typeof env.build !== 'function' || typeof env.capture !== 'function') throw Error('Expected native CarEnvironment interface');
  if (env.__realPanoReflections) throw Error('Real panorama reflections already installed');
  const captureHook = options.captureHook ?? null;
  if (captureHook && (typeof captureHook.signature !== 'function' || typeof captureHook.prepare !== 'function' || typeof captureHook.dispose !== 'function')) throw Error('Capture hook requires signature, prepare and dispose');
  const {probes, maxHz, cacheSize} = checkedSpec(spec, a.drive.duration);
  await a.car.ready; adapter.check();
  if (env.__realPanoReflections) throw Error('Real panorama reflections already installed while waiting for the car');
  const materials = [a.car.paint, a.car.glass];
  if (materials.some(m => !m?.isMeshPhysicalMaterial || !m.envMapRotation?.copy)) throw Error('Expected native paint/glass physical materials with env rotation');
  const domes = env.scene.children.filter(o => o.isMesh && o.material === mat);
  const grounds = env.scene.children.filter(o => o.isMesh && o.material === env.groundMat);
  if (domes.length !== 1 || grounds.length !== 1 || Math.abs(domes[0].rotation.x + Math.PI / 2) > 1e-8) throw Error('Unexpected native Z-up dome / Y-up cube geometry');
  const win = a.renderer.domElement.ownerDocument.defaultView;
  const saved = {
    vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, uniforms: mat.uniforms,
    panoBlend: mat.uniforms.panoBlend.value, envFloor: mat.uniforms.envFloor.value,
    build: env.build, capture: env.capture, groundVisible: grounds[0].visible,
    environment: a.scene.environment, environmentRotation: a.scene.environmentRotation.clone(),
    groundColour: env.groundMat.color.clone(), envPending: a.envPending,
    material: materials.map(m => ({envMap: m.envMap, envMapRotation: m.envMapRotation.clone(), envMapIntensity: m.envMapIntensity})),
  };
  const realUniformKeys = ['realProbe0', 'realProbe1', 'realWorldToERP0', 'realWorldToERP1', 'realRoad0', 'realRoad1', 'realMix'];
  if (realUniformKeys.some(key => Object.hasOwn(mat.uniforms, key))) throw Error('Real panorama uniform slots already occupied');
  const cache = new Map(); let disposed = false, installed = false, raf = 0, loading = null, loadingIndices = [], active = null;
  let requestedRouteT = a.getStats().T, requested = probeBracket(probes, requestedRouteT), applied = null, appliedT = null, builds = 0, captureRequests = 0, lastBuildAt = -Infinity, lastError = null, failedPair = null;
  let appliedCaptureSignature = null;
  const live = () => !disposed && !adapter.dead && a.sceneKey === sceneKey && a.env === env;
  const pairKey = p => p.i + ':' + p.j;
  function prune(extra = []) {
    const keep = new Set([...(active ? [active.i, active.j] : []), ...extra]);
    for (const [i, e] of cache) if (!keep.has(i) && e.texture) { e.texture.dispose(); cache.delete(i); }
  }
  async function load(i) {
    if (cache.has(i)) return cache.get(i).promise;
    const e = {texture: null, promise: null}; cache.set(i, e);
    e.promise = (async () => {
      const parsed = await new THREE.TextureLoader().loadAsync(new URL(probes[i].url, baseURL).href);
      if (!live()) { parsed.dispose(); throw Error('Scene changed during reflection image load'); }
      try {
        if (parsed.image.width !== 2048 || parsed.image.height !== 1024) throw Error('Expected declared 2048x1024 ERP JPEG');
        parsed.flipY = false; parsed.colorSpace = THREE.NoColorSpace;
        parsed.wrapS = THREE.RepeatWrapping; parsed.wrapT = THREE.ClampToEdgeWrapping;
        parsed.minFilter = THREE.LinearMipmapLinearFilter; parsed.magFilter = THREE.LinearFilter; parsed.generateMipmaps = true;
        e.texture = adapter.nativeTexture(parsed); return e.texture;
      } finally { parsed.dispose(); }
    })().catch(error => { cache.delete(i); throw error; });
    return e.promise;
  }
  function setInputs(p) {
    const u = mat.uniforms;
    u.realProbe0.value = cache.get(p.i).texture; u.realProbe1.value = cache.get(p.j).texture;
    u.realWorldToERP0.value.fromArray(probes[p.i].world_to_erp_column_major);
    u.realWorldToERP1.value.fromArray(probes[p.j].world_to_erp_column_major);
    u.realRoad0.value.fromArray(probes[p.i].road_colour_srgb); u.realRoad1.value.fromArray(probes[p.j].road_colour_srgb); u.realMix.value = p.weight;
    mat.uniformsNeedUpdate = true;
  }
  function bindTexture(texture) {
    a.scene.environment = texture;
    materials.forEach(m => { if (m.envMap !== texture) { m.envMap = texture; m.needsUpdate = true; } m.envMapRotation.copy(a.scene.environmentRotation); });
    syncNativeEnvironmentIntensity();
  }
  function syncNativeEnvironmentIntensity() {
    // Explicit envMap bypasses Three's scene.environmentIntensity. Preserve the
    // native day/night multiplier without changing the original material ratios.
    const intensity = a.scene.environmentIntensity;
    if (!Number.isFinite(intensity) || intensity < 0) throw Error('Invalid native environment intensity');
    materials.forEach((m, i) => { m.envMapIntensity = saved.material[i].envMapIntensity * intensity; });
  }
  function rebuild(now = win.performance.now()) {
    if (!installed || !live() || !active || pairKey(active) !== pairKey(requested) || now - lastBuildAt < 1000 / maxHz) return env.texture ?? saved.environment;
    const captureSignature = captureHook ? captureHook.signature() : null;
    if (captureHook && typeof captureSignature !== 'string') throw Error('Capture signature must be a stable string');
    // World-fixed probes do not change when a paused observer moves or rotates.
    if (applied && appliedT === requestedRouteT && applied.i === requested.i && applied.j === requested.j && applied.weight === requested.weight && captureSignature === appliedCaptureSignature) return env.texture;
    captureHook?.prepare({T: requestedRouteT, signature: captureSignature});
    active = {...requested}; setInputs(active);
    // Original build retains native cube target, renderer, PMREM and target reuse.
    const road = env.groundMat.color.clone().fromArray(probes[active.i].road_colour_srgb);
    const texture = saved.build.call(env, road, 1, 0);
    bindTexture(texture); lastBuildAt = now; applied = {...active}; appliedT = requestedRouteT; appliedCaptureSignature = captureSignature; builds++; return texture;
  }
  function requestPair() {
    if (!live() || loading || failedPair === pairKey(requested)) return;
    if (cache.get(requested.i)?.texture && cache.get(requested.j)?.texture) { active = {...requested}; prune([active.i, active.j]); return; }
    const p = {...requested}; prune([p.i, p.j]); loadingIndices = [p.i, p.j];
    loading = Promise.all([load(p.i), load(p.j)]).then(() => {
      if (!live()) return;
      if (pairKey(p) === pairKey(requested)) { active = {...requested}; lastError = null; rebuild(); }
    }).catch(e => { if (live()) { lastError = String(e); failedPair = pairKey(p); } }).finally(() => {
      loading = null; loadingIndices = [];
      if (live()) { prune([requested.i, requested.j]); if (pairKey(p) !== pairKey(requested)) requestPair(); }
    });
  }
  function update(T = a.getStats().T) {
    if (!live()) { if (!disposed) dispose(); return snapshot(); }
    syncNativeEnvironmentIntensity();
    requested = probeBracket(probes, T); requestedRouteT = T; requestPair(); rebuild(); return snapshot();
  }
  function wrappedBuild() {
    if (!live()) { dispose(); return env.build.apply(env, arguments); }
    update(); return env.texture ?? saved.environment;
  }
  function wrappedCapture() { captureRequests++; /* No framebuffer blit, no final-frame/ego contamination. */ }
  function dispose() {
    if (disposed) return;
    disposed = true; if (raf) win.cancelAnimationFrame(raf);
    // Remove capture-only objects before the original native environment is rebuilt.
    try { captureHook?.dispose(); } catch (e) { lastError = 'Capture hook disposal failed: ' + String(e); }
    if (installed) {
      if (env.build === wrappedBuild) env.build = saved.build;
      if (env.capture === wrappedCapture) env.capture = saved.capture;
      // Cached Three programs retain this exact uniform-map identity. Switching
      // shaders invalidates the upload sequence; only our extra keys are removed.
      mat.vertexShader = saved.vertexShader; mat.fragmentShader = saved.fragmentShader;
      for (const key of realUniformKeys) delete saved.uniforms[key];
      saved.uniforms.panoBlend.value = saved.panoBlend; saved.uniforms.envFloor.value = saved.envFloor;
      mat.needsUpdate = true; mat.uniformsNeedUpdate = true;
      grounds[0].visible = saved.groundVisible; env.groundMat.color.copy(saved.groundColour);
      materials.forEach((m, i) => { m.envMap = saved.material[i].envMap; m.envMapRotation.copy(saved.material[i].envMapRotation); m.envMapIntensity = saved.material[i].envMapIntensity; m.needsUpdate = true; });
      a.envPending = 0;
      // PMREM target is reused in place: reconstruct original contents, not only its reference.
      if (a.env === env) {
        try { a.scene.environment = saved.build.call(env, a.roadColour(), ...a.envParams()); }
        catch (e) { a.scene.environment = saved.environment; lastError = 'Original environment rebuild failed: ' + String(e); }
      }
    }
    if (env.__realPanoReflections === api) delete env.__realPanoReflections;
    for (const e of cache.values()) e.texture?.dispose(); cache.clear();
  }
  function snapshot() {
    return {
      type: 'real_panorama_IBL_approximation', disposed, installed, scene_key: sceneKey,
      requested_T: requestedRouteT, applied_T: appliedT, applied_probe_sample_T: applied?.T ?? null, loading: !!loading, loading_indices: [...loadingIndices], error: lastError,
      applied_capture_signature: appliedCaptureSignature,
      requested_bracket: {...requested},
      sources: applied ? [applied.i, applied.j].map(i => ({index: i, physical_index: probes[i].physical_index ?? probes[i].index ?? null, T: probes[i].T, url: probes[i].url, world_to_erp_column_major: probes[i].world_to_erp_column_major, road_colour_srgb: probes[i].road_colour_srgb})) : [],
      blend: applied?.weight ?? null, build_count: builds, max_hz: maxHz, native_cube_size: env.cube?.width ?? 128,
      pmrem_texture_id: env.texture?.id ?? null, scene_environment_texture_id: a.scene.environment?.id ?? null,
      suppressed_frame_capture_requests: captureRequests, framebuffer_capture_disabled: installed && !disposed && env.capture === wrappedCapture,
      cache_indices: [...cache.keys()], cache_texture_count: [...cache.values()].filter(e => e.texture).length, cache_limit: cacheSize,
      ground_circle_visible: grounds[0].visible, nadir_transition_degrees: [-40, -20],
      materials: materials.map(m => ({name: m.name, envMap_id: m.envMap?.id ?? null, envMapIntensity: m.envMapIntensity, envMapRotation: m.envMapRotation.toArray(), roughness: m.roughness, metalness: m.metalness, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness})),
      camera_independent_sampling: true, finite_parallax_reconstruction: false, normal_car_reflection_capture_restored: disposed && env.capture === saved.capture,
    };
  }
  const api = {snapshot, dispose, update};
  env.__realPanoReflections = api; // Reserve installation across the asynchronous initial image loads.
  try {
    // Load the two bracketing physical probes before touching the active native material.
    loadingIndices = [requested.i, requested.j]; await Promise.all(loadingIndices.map(load)); loadingIndices = []; adapter.check();
    if (!live()) throw Error('Scene changed before reflection installation');
    // Do not replace the map or any native uniform slot: WebGLRenderer caches
    // materialProperties.uniforms on first program acquisition, not every lookup.
    Object.assign(mat.uniforms, {
      realProbe0: {value: null}, realProbe1: {value: null},
      realWorldToERP0: {value: a.ctl.camera.matrixWorld.clone()}, realWorldToERP1: {value: a.ctl.camera.matrixWorld.clone()},
      realRoad0: {value: a.ctl.camera.position.clone()}, realRoad1: {value: a.ctl.camera.position.clone()}, realMix: {value: 0},
    });
    mat.vertexShader = realPanoVertexShader; mat.fragmentShader = realPanoFragmentShader; mat.needsUpdate = true;
    grounds[0].visible = false; env.build = wrappedBuild; env.capture = wrappedCapture; a.envPending = 0;
    installed = true; env.__realPanoReflections = api; active = {...requested}; rebuild();
    const tick = () => { if (disposed) return; try { update(); } catch (e) { lastError = String(e); dispose(); } if (!disposed) raf = win.requestAnimationFrame(tick); };
    raf = win.requestAnimationFrame(tick); return api;
  } catch (e) { lastError = String(e); dispose(); throw e; }
}
