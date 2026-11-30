// scripts/verify-models.mjs
// Checks every web copy in public/models/seagrass/ against its original in ../3D/:
// same bones and skin, skin weights still normalised, the 5 morph targets present
// with the same names and (within quantisation error) the same shape, and the
// sway animation present with the same length and channels.
//
// Run:  npm run verify-models            (exits with code 1 if anything fails)
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { SOURCE_DIR, OUT_DIR, SPECIES } from './optimize-models.mjs';

const MORPHS = ['current_sway_left', 'current_sway_right', 'wave_surge', 'low_tide_flattened', 'wilted'];
const CLIP = 'current_sway_loop';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

function summary(doc) {
  const root = doc.getRoot();
  const skins = root.listSkins().map((s) => s.listJoints().map((j) => j.getName()));
  const anims = root.listAnimations().map((a) => {
    let dur = 0;
    for (const s of a.listSamplers()) dur = Math.max(dur, s.getInput().getMax([])[0]);
    const chans = a.listChannels().map((c) => `${c.getTargetNode()?.getName()}.${c.getTargetPath()}`).sort();
    return { name: a.getName(), dur, chans };
  });
  const morphNames = new Set();
  const morphSize = {};          // target name -> largest displacement / mesh size
  // Meshopt quantisation stores positions in a normalised range and moves the
  // real scale into the skin's bind matrices, so morph offsets are compared
  // relative to the size of their own (stored) mesh, not in metres.
  let meshSize = 0;
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    // decoded values (getMin/getMax would give the raw stored integers)
    const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity]; const v = [];
    for (let k = 0; k < pos.getCount(); k++) {
      pos.getElement(k, v);
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v[i]); hi[i] = Math.max(hi[i], v[i]); }
    }
    meshSize = Math.max(meshSize, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  }
  let worstWeightSum = 0;
  let skinned = 0;
  for (const mesh of root.listMeshes()) {
    const names = mesh.getExtras()?.targetNames ?? [];
    for (const prim of mesh.listPrimitives()) {
      prim.listTargets().forEach((t, i) => {
        const nm = names[i] ?? `#${i}`;
        morphNames.add(nm);
        const pos = t.getAttribute('POSITION');
        if (!pos) return;
        const v = [];
        let mx = 0;
        for (let k = 0; k < pos.getCount(); k++) {
          pos.getElement(k, v);
          mx = Math.max(mx, Math.hypot(v[0], v[1], v[2]));
        }
        morphSize[nm] = Math.max(morphSize[nm] ?? 0, mx / meshSize);
      });
      const w = prim.getAttribute('WEIGHTS_0');
      if (w && prim.getAttribute('JOINTS_0')) {
        skinned++;
        const v = [];
        for (let k = 0; k < w.getCount(); k++) {
          w.getElement(k, v);
          worstWeightSum = Math.max(worstWeightSum, Math.abs(v[0] + v[1] + v[2] + v[3] - 1));
        }
      }
    }
  }
  return { skins, anims, morphNames: [...morphNames].sort(), morphSize, worstWeightSum, skinned };
}

let failures = 0;
const rows = [];
for (const sp of SPECIES) {
  for (const lod of [0, 1, 2, 3]) {
    const name = `${sp}_LOD${lod}.glb`;
    const a = summary(await io.read(path.join(SOURCE_DIR, sp, name)));
    const b = summary(await io.read(path.join(OUT_DIR, sp, name)));
    const errs = [];
    if (JSON.stringify(a.skins) !== JSON.stringify(b.skins)) errs.push('skeleton differs');
    if (!b.skinned) errs.push('no skinned primitives');
    if (b.worstWeightSum > 0.01) errs.push(`skin weights not normalised (off by ${b.worstWeightSum.toFixed(3)})`);
    for (const m of MORPHS) {
      if (!b.morphNames.includes(m)) { errs.push(`morph target missing: ${m}`); continue; }
      const sa = a.morphSize[m] ?? 0;
      const sb = b.morphSize[m] ?? 0;
      if (!(sb > 0) || Math.abs(sa - sb) > 0.02 * sa) errs.push(`morph ${m} changed: ${sa.toFixed(4)} -> ${sb.toFixed(4)} (x mesh size)`);
    }
    const ca = a.anims.find((x) => x.name === CLIP);
    const cb = b.anims.find((x) => x.name === CLIP);
    if (!cb) errs.push(`animation missing: ${CLIP}`);
    else if (ca) {
      if (Math.abs(ca.dur - cb.dur) > 1e-3) errs.push(`animation length ${ca.dur} -> ${cb.dur} s`);
      if (JSON.stringify(ca.chans) !== JSON.stringify(cb.chans)) errs.push('animation channels differ');
    }
    const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(2);
    rows.push(`${errs.length ? 'FAIL' : 'ok  '} ${name.padEnd(38)} ${mb(path.join(OUT_DIR, sp, name)).padStart(6)} MB  `
      + `bones ${b.skins.flat().length}, morphs ${b.morphNames.filter((m) => MORPHS.includes(m)).length}/5, `
      + `clip ${cb ? cb.dur.toFixed(2) + ' s' : '-'}${errs.length ? '  <- ' + errs.join('; ') : ''}`);
    failures += errs.length ? 1 : 0;
  }
}
console.log(rows.join('\n'));
console.log(failures ? `\n${failures} file(s) FAILED` : '\nAll files passed.');
process.exit(failures ? 1 : 0);
