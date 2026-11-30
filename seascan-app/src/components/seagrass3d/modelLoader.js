// src/components/seagrass3d/modelLoader.js
// Loading, measuring and disposing the 3D seagrass models. Part of the lazily
// loaded viewer chunk (imports three.js).
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MODEL_BASE, HOTSPOTS_URL } from '../../lib/seagrassModels';

let loader = null;
function getLoader() {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder); // files are EXT_meshopt_compression (npm run optimize-models)
  }
  return loader;
}

const abortError = () => new DOMException('Aborted', 'AbortError');

/**
 * Download and parse one .glb. onProgress(loadedBytes, totalBytes) is called as
 * data arrives; expectedBytes (from manifest.json) is used when the server sends
 * no length (or a compressed one).
 */
export async function loadGLB(url, { signal, onProgress, expectedBytes } = {}) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = expectedBytes || Number(res.headers.get('content-length')) || 0;
  let buffer;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress?.(got, Math.max(total, got));
    }
    const bytes = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { bytes.set(c, o); o += c.length; }
    buffer = bytes.buffer;
  } else {
    buffer = await res.arrayBuffer();
    onProgress?.(buffer.byteLength, buffer.byteLength);
  }
  if (signal?.aborted) throw abortError();
  const gltf = await getLoader().parseAsync(buffer, url.slice(0, url.lastIndexOf('/') + 1));
  if (signal?.aborted) { disposeObject(gltf.scene); throw abortError(); }
  prepare(gltf);
  return gltf;
}

/** Shadows, no culling of animated parts, and the rest pose of every bone (for hotspots). */
function prepare(gltf) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const bones = [];
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // swaying leaves move outside the rest-pose bounds
      // COLOR_0 in these files is the flex mask (0 at the base -> 1 at the tip),
      // not a colour; used as one it would paint the rhizome and roots black.
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.vertexColors) { m.vertexColors = false; m.needsUpdate = true; }
      }
    }
    if (o.isBone) bones.push({ bone: o, pos: o.getWorldPosition(new Vector3()), inv: o.matrixWorld.clone().invert() });
  });
  root.userData.restBones = bones;
  root.userData.frame = measure(root);
}

/** Bounding box of the plant (skinned meshes measured with their bones). */
function measure(root) {
  const box = new Box3().setFromObject(root);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  return { center, size, radius: Math.max(size.length() / 2, 1e-4), minY: box.min.y };
}

/** Free the GPU memory of a loaded model (geometry, materials, textures, bone textures). */
export function disposeObject(root) {
  const textures = new Set();
  root.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton?.dispose();
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && v.isTexture) textures.add(v);
      m.dispose();
    }
  });
  // (the decoded images are left to the garbage collector: closing an ImageBitmap
  // by hand can race a texture upload that is still pending)
  for (const t of textures) t.dispose();
}

// Small JSON files, fetched once per page visit.
const jsonCache = new Map();
function getJSON(url) {
  if (!jsonCache.has(url)) {
    // no-cache: revalidate every time (vercel.json caches /models/ for a week), so an
    // edited hotspots.json or new manifest shows up at once
    jsonCache.set(url, fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  }
  return jsonCache.get(url);
}
export const loadManifest = () => getJSON(`${MODEL_BASE}manifest.json`);
export const loadHotspots = () => getJSON(HOTSPOTS_URL);
