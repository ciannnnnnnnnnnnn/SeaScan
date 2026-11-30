// scripts/optimize-models.mjs
// Makes the web copies of the 3D seagrass models.
//
//   source (originals, kept):  ../3D/<species>/<species>_LOD{0..3}.glb
//   output (used by the app):  public/models/seagrass/<species>/<species>_LOD{0..3}.glb
//   sizes:                     public/models/seagrass/manifest.json (bytes per file,
//                              used for the loading progress bar)
//   still image:               ../3D/renders/<species>_hero.png
//                           -> public/models/seagrass/<species>/<species>_still.webp
//                              (fallback when WebGL is unavailable, library thumbnail)
//
// Geometry: Meshopt compression (EXT_meshopt_compression + quantization).
// Textures: WebP, resized per LOD.
// The skeleton, skin weights, the 5 morph targets and the sway animation are
// kept: the steps that could merge or rewrite skinned / morphing meshes
// (simplify, join, flatten, instance, palette) are switched off.
//
// Run:  npm run optimize-models            (all species)
//       npm run optimize-models -- halophila_ovalis
// Then: npm run verify-models
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE_DIR = path.join(root, '..', '3D');
export const OUT_DIR = path.join(root, 'public', 'models', 'seagrass');

export const SPECIES = [
  'enhalus_acoroides', 'thalassia_hemprichii', 'cymodocea_rotundata', 'cymodocea_serrulata',
  'halodule_uninervis', 'halodule_pinifolia', 'halophila_ovalis', 'halophila_minor',
  'syringodium_isoetifolium',
];

// Longest texture side per LOD. LOD0 keeps full resolution (HD close-up only).
const TEXTURE_SIZE = { 0: 4096, 1: 2048, 2: 1024, 3: 512 };

const cli = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'gltf-transform.cmd' : 'gltf-transform');

function optimize(src, dst, lod) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const args = [
    'optimize', src, dst,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(TEXTURE_SIZE[lod]),
    '--no-simplify', '--no-join', '--no-flatten', '--no-instance', '--no-palette',
  ];
  const r = spawnSync(`"${cli}"`, args.map((a) => `"${a}"`), { shell: true, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`gltf-transform failed for ${src}:\n${r.stdout}\n${r.stderr}`);
  }
}

async function still(sp) {
  const src = path.join(SOURCE_DIR, 'renders', `${sp}_hero.png`);
  const dst = path.join(OUT_DIR, sp, `${sp}_still.webp`);
  if (!fs.existsSync(src)) { console.warn(`no still image: ${src}`); return; }
  await sharp(src).resize({ width: 720, withoutEnlargement: true }).webp({ quality: 78 }).toFile(dst);
  console.log(`${sp}_still.webp`.padEnd(38), `${(fs.statSync(dst).size / 1e3).toFixed(0).padStart(9)} kB`);
}

export function writeManifest() {
  // version: added to the model URLs by the viewer, so browsers fetch replaced models
  // instead of week-old cached copies
  const out = { version: Date.now().toString(36) };
  for (const sp of SPECIES) {
    const size = (f) => (fs.existsSync(f) ? fs.statSync(f).size : null);
    out[sp] = {
      lods: [0, 1, 2, 3].map((l) => size(path.join(OUT_DIR, sp, `${sp}_LOD${l}.glb`))),
      still: size(path.join(OUT_DIR, sp, `${sp}_still.webp`)),
    };
  }
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(out, null, 2)}\n`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const only = process.argv.slice(2);
  const list = only.length ? only : SPECIES;
  for (const sp of list) {
    if (!SPECIES.includes(sp)) throw new Error(`Unknown species: ${sp}`);
    for (const lod of [0, 1, 2, 3]) {
      const name = `${sp}_LOD${lod}.glb`;
      const src = path.join(SOURCE_DIR, sp, name);
      const dst = path.join(OUT_DIR, sp, name);
      if (!fs.existsSync(src)) throw new Error(`Missing source model: ${src}`);
      optimize(src, dst, lod);
      const a = fs.statSync(src).size / 1e6;
      const b = fs.statSync(dst).size / 1e6;
      console.log(`${name.padEnd(38)} ${a.toFixed(2).padStart(6)} MB -> ${b.toFixed(2).padStart(6)} MB`);
    }
    await still(sp);
  }
  writeManifest();
}
