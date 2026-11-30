// src/lib/seagrassModels.js
// The 3D seagrass models used by components/seagrass3d/ (no three.js here, so
// this file is cheap to import from any page).
//
// Files (made by `npm run optimize-models` from the originals in ../3D/):
//   public/models/seagrass/<key>/<key>_LOD0..3.glb   Meshopt + WebP
//   public/models/seagrass/<key>/<key>_still.webp    still image (fallback, thumbnails)
//   public/models/seagrass/hotspots.json             identification hotspots (editable)

export const MODEL_BASE = '/models/seagrass/';

// Matching is by scientific name, so it keeps working if an admin edits a slug.
const KEYS_BY_NAME = {
  'enhalus acoroides': 'enhalus_acoroides',
  'thalassia hemprichii': 'thalassia_hemprichii',
  'cymodocea rotundata': 'cymodocea_rotundata',
  'cymodocea serrulata': 'cymodocea_serrulata',
  'oceana serrulata': 'cymodocea_serrulata', // newer name of C. serrulata (WoRMS 2021)
  'halodule uninervis': 'halodule_uninervis',
  'halodule pinifolia': 'halodule_pinifolia',
  'halophila ovalis': 'halophila_ovalis',
  'halophila minor': 'halophila_minor',
  'syringodium isoetifolium': 'syringodium_isoetifolium',
};

export const SPECIES_KEYS = [...new Set(Object.values(KEYS_BY_NAME))];

/** Model key for a scientific name (e.g. "Halophila ovalis" -> "halophila_ovalis"), or null. */
export function speciesKeyFor(scientificName) {
  const name = String(scientificName || '').toLowerCase().trim().replace(/\s+/g, ' ');
  return KEYS_BY_NAME[name] ?? null;
}

/** "halophila_ovalis" -> "Halophila ovalis" */
export function displayName(key) {
  const s = String(key || '').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Look-alike pairs for the Compare mode, with what to look at.
export const LOOKALIKES = {
  halodule_uninervis: { other: 'halodule_pinifolia', features: 'leaf width and tip teeth' },
  halodule_pinifolia: { other: 'halodule_uninervis', features: 'leaf width and tip teeth' },
  halophila_ovalis: { other: 'halophila_minor', features: 'blade size and number of cross veins' },
  halophila_minor: { other: 'halophila_ovalis', features: 'blade size and number of cross veins' },
  cymodocea_rotundata: { other: 'cymodocea_serrulata', features: 'smooth vs serrated leaf tip' },
  cymodocea_serrulata: { other: 'cymodocea_rotundata', features: 'smooth vs serrated leaf tip' },
};

export const modelUrl = (key, lod) => `${MODEL_BASE}${key}/${key}_LOD${lod}.glb`;
export const stillUrl = (key) => `${MODEL_BASE}${key}/${key}_still.webp`;
export const HOTSPOTS_URL = `${MODEL_BASE}hotspots.json`;

/**
 * Whether the HD model (LOD0, 1.3-4.3 MB) may load on its own when the user
 * zooms in. Phones, low-memory devices and data-saver mode only get it from
 * the "HD detail" button.
 */
export function canAutoLoadHD() {
  if (typeof navigator === 'undefined') return false;
  const conn = navigator.connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return false;
  if (navigator.deviceMemory && navigator.deviceMemory < 4) return false;
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return !(coarse || mobileUA);
}

/**
 * Links the cameras of two viewers (Compare mode). Each viewer subscribes a
 * listener and publishes its view (rotation + zoom relative to its own framing),
 * so the plants turn and zoom together even though they differ in size.
 */
export function createCameraSync() {
  const listeners = new Set();
  return {
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    publish(from, view) { for (const fn of listeners) if (fn !== from) fn(view); },
  };
}

let webglOk = null;
/** True when the browser can create a WebGL context (checked once). */
export function hasWebGL() {
  if (webglOk !== null) return webglOk;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    webglOk = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglOk = false;
  }
  return webglOk;
}
