"""Validate every exported species: geometry, UVs, skinning, morphs, textures.
usage: python3 validate.py  -> writes exports/VALIDATION.md"""
import os, sys, glob, json, struct
import numpy as np
import bpy
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__))


def check_mesh(ob):
    me = ob.data
    nv, nf = len(me.vertices), len(me.polygons)
    co = np.zeros(nv * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ls = np.zeros(nf, int); me.polygons.foreach_get('loop_total', ls)
    lst = np.zeros(nf, int); me.polygons.foreach_get('loop_start', lst)
    lv = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', lv)
    # directed edges
    nxt = np.arange(len(lv)) + 1
    ends = lst + ls
    nxt[ends - 1] = lst
    a, b = lv, lv[nxt]
    und = np.sort(np.stack([a, b], 1), 1)
    _, cnt = np.unique(und, axis=0, return_counts=True)
    nonmanifold = int(np.sum(cnt != 2))
    _, dcnt = np.unique(np.stack([a, b], 1), axis=0, return_counts=True)
    inconsistent = int(np.sum(dcnt > 1))
    ngons = int(np.sum(ls > 4)); tris = int(np.sum(ls == 3)); quads = int(np.sum(ls == 4))
    # zero-area faces
    area = np.zeros(nf); me.polygons.foreach_get('area', area)
    degenerate = int(np.sum(area < 1e-14))
    # shells + outward orientation (signed volume per shell)
    g = coo_matrix((np.ones(len(a)), (a, b)), shape=(nv, nv))
    ncomp, lab = connected_components(g, directed=False)
    vol = np.zeros(ncomp)
    for k in range(1, 4):
        m = ls > k
        if not m.any():
            continue
        i0 = lv[lst[m]]; i1 = lv[lst[m] + k - 1]; i2 = lv[lst[m] + k]
        v = np.einsum('ij,ij->i', co[i0], np.cross(co[i1], co[i2]))
        np.add.at(vol, lab[i0], v)
    inverted = int(np.sum(vol < 0))
    # UVs
    uv = np.zeros(len(me.loops) * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    uv_u_out = int(np.sum((uv[:, 0] < -1e-6) | (uv[:, 0] > 1 + 1e-6)))
    # skin
    maxinf = 0; badsum = 0
    w = np.zeros(nv); inf = np.zeros(nv, int)
    for v in me.vertices:
        gs = [x.weight for x in v.groups if x.weight > 0]
        inf[v.index] = len(gs); w[v.index] = sum(gs)
    maxinf = int(inf.max()); badsum = int(np.sum(np.abs(w - 1) > 0.02))
    keys = [k.name for k in me.shape_keys.key_blocks[1:]] if me.shape_keys else []
    return dict(vertices=nv, faces=nf, tris_total=int(np.sum(ls - 2)), quads=quads, tri_faces=tris, ngons=ngons,
                shells=int(ncomp), nonmanifold_edges=nonmanifold, inconsistent_winding=inconsistent,
                inverted_shells=inverted, degenerate_faces=degenerate, uv_u_out_of_range=uv_u_out,
                max_bone_influences=maxinf, unnormalized_weights=badsum, morph_targets=keys)


def glb_info(path):
    f = open(path, 'rb').read()
    l = struct.unpack('<I', f[12:16])[0]; j = json.loads(f[20:20 + l])
    return dict(size_mb=round(len(f) / 1e6, 1), animations=[a['name'] for a in j.get('animations', [])],
                joints=len(j['skins'][0]['joints']) if j.get('skins') else 0,
                morphs=len(j['meshes'][0]['primitives'][0].get('targets', [])))


def main():
    from PIL import Image
    rows = []; out = {}
    for d in sorted(glob.glob(f'{HERE}/exports/*/')):
        key = os.path.basename(d.rstrip('/'))
        bpy.ops.wm.open_mainfile(filepath=f'{d}{key}_source.blend')
        res = {}
        for ob in sorted([o for o in bpy.data.objects if o.type == 'MESH'], key=lambda o: o.name):
            lod = ob.name.split('_')[-1]
            r = check_mesh(ob)
            r['glb'] = glb_info(f'{d}{key}_{lod}.glb')
            res[lod] = r
        tex = {}
        for p in glob.glob(f'{d}textures/*.png'):
            w, h = Image.open(p).size
            tex[os.path.basename(p)] = (w, h, (w & (w - 1)) == 0 and (h & (h - 1)) == 0)
        res['textures'] = tex
        out[key] = res
    with open(f'{HERE}/exports/validation.json', 'w') as fh:
        json.dump(out, fh, indent=1)
    L = ['# Validation report', '',
         'Every part is a closed shell (rhizome, each root, sheath, each leaf...). "Shells" counts them; '
         'non-manifold edges / inconsistent winding / inverted shells must all be 0.', '',
         '| Species | LOD | Verts | Tris | Quads | Tris(faces) | N-gons | Shells | Non-manifold | Bad winding | Inverted | Degenerate | UV U out | Max influences | Morphs | Anim | GLB MB |',
         '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
    ok = True
    for key, res in out.items():
        for lod in sorted(k for k in res if k.startswith('LOD')):
            r = res[lod]
            L.append(f"| {key} | {lod} | {r['vertices']:,} | {r['tris_total']:,} | {r['quads']:,} | {r['tri_faces']:,} | {r['ngons']} | {r['shells']} | "
                     f"{r['nonmanifold_edges']} | {r['inconsistent_winding']} | {r['inverted_shells']} | {r['degenerate_faces']} | "
                     f"{r['uv_u_out_of_range']} | {r['max_bone_influences']} | {len(r['morph_targets'])} | {len(r['glb']['animations'])} | {r['glb']['size_mb']} |")
            ok &= (r['nonmanifold_edges'] == 0 and r['inconsistent_winding'] == 0 and r['inverted_shells'] == 0
                   and r['ngons'] == 0 and r['max_bone_influences'] <= 4 and r['unnormalized_weights'] == 0
                   and len(r['morph_targets']) == 5 and r['uv_u_out_of_range'] == 0)
        bad_tex = [n for n, (w, h, p2) in res['textures'].items() if not p2]
        ok &= not bad_tex
    L += ['', f'**Overall: {"PASS" if ok else "FAIL"}**', '']
    open(f'{HERE}/exports/VALIDATION.md', 'w').write('\n'.join(L))
    print('\n'.join(L))


if __name__ == '__main__':
    main()
