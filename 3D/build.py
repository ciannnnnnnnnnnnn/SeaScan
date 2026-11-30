"""Build one species in Blender: textures, LOD meshes, rig, morph targets,
sway animation, GLB export, .blend source.
usage: python3 build.py <species_key> [--lods 0,1,2,3]"""
import sys, os, time, json, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from species import SPECIES, build_plant, MM, CM
from common import tex

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'exports')
POSES = {
    'current_sway_left': dict(current=(0, 1, 0), strength=1.3),
    'current_sway_right': dict(current=(0, -1, 0), strength=1.3),
    'wave_surge': dict(current=(1, 0, 0.15), strength=1.8),
    'low_tide_flattened': dict(current=(0.4, 0.3, -1), strength=4.0, zmin=0.0),
    'wilted': dict(current=(0, 0, -1), strength=1.4, zmin=0.0),
}
FPS, SECONDS = 24, 4


def log(*a):
    print('[build]', *a, flush=True)


# ------------------------------------------------------------------ textures

def make_textures(key, sp, folder):
    paths = {}
    W, H = sp['leaf_tex_px']
    if sp['kind'] == 'paddle':
        bl = sp['blade']
        m = tex.blade_maps(sp['blade_tex'], H, W, bl['W'] * 1000, bl['L'] * 1000)
    else:
        lengths = [l for s in sp['shoots'] for l in s['leaves']]
        Lmm = (np.mean(lengths) + sp['sheath_h']) * 1000
        wmm = sp['leaf']['W'] * 1000 if sp['kind'] == 'strap' else 2 * np.pi * sp['leaf']['R'] * 1000
        m = tex.leaf_maps(sp['leaf_tex'], H, W, wmm, Lmm)
    paths['leaf'] = tex.write_set(m, folder, f'{key}_leaf')
    a = sp['atlas']; rz = sp['rhizome']; ro = sp['roots']
    spec = {
        'rhizome': dict(a['rhizome'], circ_mm=2 * np.pi * rz['r'] * 1000, tile_mm=rz['internode'] * 1000),
        'root': dict(a['root'], circ_mm=2 * np.pi * ro['r'] * 1000, tile_mm=24 * ro['r'] * 1000),
        'sheath': dict(a['sheath'], circ_mm=2 * np.pi * sp.get('sheath_r', 1 * MM) * 1000,
                       tile_mm=sp.get('sheath_h', 4 * MM) * 1000),
        'fibre': dict(a['fibre'], circ_mm=1.2, tile_mm=5.0),
    }
    m = tex.atlas_maps(spec, 2048)
    paths['atlas'] = tex.write_set(m, folder, f'{key}_rhizome_root_atlas')
    return paths


def gltf_output_group():
    g = bpy.data.node_groups.get('glTF Material Output')
    if g:
        return g
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    g.nodes.new('NodeGroupInput')
    return g


def load_img(path, colorspace, scale=1):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    if scale > 1:
        name = os.path.basename(path).replace('.png', f'_{img.size[0] // scale}.png')
        if name in bpy.data.images:
            return bpy.data.images[name]
        c = img.copy(); c.name = name
        c.scale(img.size[0] // scale, img.size[1] // scale)
        c.colorspace_settings.name = colorspace
        return c
    return img


def make_material(name, p, scale=1, subsurface=0.0, sss_col=(0.4, 0.7, 0.2)):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (600, 0)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location = (300, 0)
    nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    alb = nt.nodes.new('ShaderNodeTexImage'); alb.image = load_img(p['albedo'], 'sRGB', scale); alb.location = (-400, 300)
    orm = nt.nodes.new('ShaderNodeTexImage'); orm.image = load_img(p['orm'], 'Non-Color', scale); orm.location = (-400, 0)
    nrm = nt.nodes.new('ShaderNodeTexImage'); nrm.image = load_img(p['normal'], 'Non-Color', scale); nrm.location = (-400, -300)
    sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.location = (-100, 0)
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (-100, -300)
    nt.links.new(alb.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(orm.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    nt.links.new(nrm.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    grp = nt.nodes.new('ShaderNodeGroup'); grp.node_tree = gltf_output_group(); grp.location = (300, -400)
    nt.links.new(sep.outputs['Red'], grp.inputs['Occlusion'])
    if subsurface:
        bsdf.inputs['Subsurface Weight'].default_value = subsurface
        bsdf.inputs['Subsurface Radius'].default_value = sss_col
        bsdf.inputs['Subsurface Scale'].default_value = 0.0008
    bsdf.inputs['IOR'].default_value = 1.4
    mat['height_map'] = p['height']
    return mat


# ------------------------------------------------------------------ mesh

def make_mesh(name, part, mats):
    me = bpy.data.meshes.new(name)
    me.from_pydata(part.V.tolist(), [], [list(f) for f in part.F])
    uv = me.uv_layers.new(name='UVMap')
    flat = np.array([c for face in part.UV for loop in face for c in loop], dtype=np.float32)
    uv.data.foreach_set('uv', flat)
    me.polygons.foreach_set('material_index', np.array(part.mat, dtype=np.int32))
    for m in mats:
        me.materials.append(m)
    me.shade_smooth()
    ca = me.color_attributes.new('flex_mask', 'BYTE_COLOR', 'POINT')
    fl = np.clip(part.flex, 0, 1)
    col = np.stack([fl, fl, fl, np.ones_like(fl)], -1).astype(np.float32).ravel()
    ca.data.foreach_set('color', col)
    me.color_attributes.active_color = ca
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ------------------------------------------------------------------ rig

def make_rig(name, plant):
    arm = bpy.data.armatures.new(name)
    rig = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    root = arm.edit_bones.new('root'); root.head = (0, 0, 0); root.tail = (0, 0, 0.01)
    chains = []
    for e, el in enumerate(plant.elements):
        sp_ = el['spine']; nb = el['nb']; s0 = el['s0']
        ss = np.linspace(s0, sp_.L, nb + 1)
        P, T, B, N = sp_.at(ss)
        names = []; parent = root
        for k in range(nb):
            b = arm.edit_bones.new(f'leaf{e:02d}_b{k:02d}')
            b.head = P[k].tolist(); b.tail = P[k + 1].tolist()
            b.align_roll(N[k].tolist())
            b.parent = parent; b.use_connect = k > 0
            parent = b; names.append(b.name)
        chains.append(dict(names=names, s0=s0, seg=(sp_.L - s0) / nb, nb=nb))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig, chains


def skin(ob, part, chains):
    groups = {'root': ob.vertex_groups.new(name='root')}
    for c in chains:
        for n in c['names']:
            groups[n] = ob.vertex_groups.new(name=n)
    nv = len(part.V)
    A = np.full(nv, -1); Bi = np.full(nv, -1); wa = np.ones(nv); wb = np.zeros(nv)
    for e, c in enumerate(chains):
        m = part.elem == e
        x = (part.s[m] - c['s0']) / c['seg']
        xp = np.clip(x - 0.5, -1.0, c['nb'] - 1)
        b0 = np.floor(xp).astype(int); fr = xp - b0
        b0 = np.clip(b0, -1, c['nb'] - 1); b1 = np.minimum(b0 + 1, c['nb'] - 1)
        fr = np.where(b0 == b1, 0.0, fr)
        idx = np.where(m)[0]
        A[idx] = np.where(b0 >= 0, e * 1000 + b0, -1); Bi[idx] = e * 1000 + b1
        wa[idx] = 1 - fr; wb[idx] = fr

    def gname(code):
        if code < 0:
            return 'root'
        e, k = divmod(int(code), 1000)
        return chains[e]['names'][k]
    for codes, ws in ((A, wa), (Bi, wb)):
        q = np.round(ws * 64) / 64
        keys = np.stack([codes, q], -1)
        for code in np.unique(codes):
            mc = codes == code
            for w in np.unique(q[mc]):
                if w <= 0:
                    continue
                ids = np.where(mc & (q == w))[0].tolist()
                groups[gname(code)].add(ids, float(w), 'ADD')
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    return mod


def animate(rig, chains, plant, seed=5):
    rng = np.random.default_rng(seed)
    rig.animation_data_create()
    act = bpy.data.actions.new('current_sway_loop')
    rig.animation_data.action = act
    n = FPS * SECONDS
    for e, c in enumerate(chains):
        ph = rng.uniform(0, 2 * np.pi); amp = rng.uniform(0.35, 0.55) / c['nb']
        for k, name in enumerate(c['names']):
            pb = rig.pose.bones[name]; pb.rotation_mode = 'XYZ'
            ramp = 0.4 + 0.6 * (k + 1) / c['nb']
            for fr in range(0, n + 1, 2):
                t = fr / n * 2 * np.pi
                pb.rotation_euler = (amp * ramp * np.sin(t - 0.45 * k + ph),
                                     0.0,
                                     0.4 * amp * ramp * np.sin(t - 0.45 * k + ph + 1.3))
                pb.keyframe_insert('rotation_euler', frame=fr + 1)
    bpy.context.scene.frame_start = 1; bpy.context.scene.frame_end = n + 1
    bpy.context.scene.render.fps = FPS


# ------------------------------------------------------------------ main

def build(key, lods=(0, 1, 2, 3)):
    t0 = time.time()
    sp = SPECIES[key]
    folder = os.path.join(OUT, key)
    tfold = os.path.join(folder, 'textures')
    os.makedirs(tfold, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    paths = make_textures(key, sp, tfold)
    log(key, 'textures', '%.0fs' % (time.time() - t0))
    stats = {}
    rig = chains = None
    for lod in lods:
        scale = {0: 1, 1: 2, 2: 4, 3: 8}[lod]
        mats = [make_material(f'{key}_leaf_LOD{lod}', paths['leaf'], scale, subsurface=0.03),
                make_material(f'{key}_rhizome_root_LOD{lod}', paths['atlas'], scale, subsurface=0.03,
                              sss_col=(0.8, 0.7, 0.5))]
        plant = build_plant(key, lod)
        ob = make_mesh(f'{key}_LOD{lod}', plant.part, mats)
        if rig is None:
            rig, chains = make_rig(f'{key}_rig', plant)
            animate(rig, chains, plant)
        skin(ob, plant.part, chains)
        ob.modifiers['Armature'].object = rig
        ob.parent = rig
        # morph targets
        ob.shape_key_add(name='Basis')
        for pname, pose in POSES.items():
            pp = build_plant(key, lod, pose=pose)
            assert len(pp.part.V) == len(plant.part.V)
            kb = ob.shape_key_add(name=pname)
            kb.data.foreach_set('co', pp.part.V.astype(np.float32).ravel())
            kb.value = 0.0
        ob.data.shape_keys.key_blocks[0].value = 1.0
        tris = sum(len(f) - 2 for f in plant.part.F)
        stats[f'LOD{lod}'] = dict(vertices=len(plant.part.V), faces=len(plant.part.F), tris=tris,
                                  edges=len(ob.data.edges), bones=sum(len(c['names']) for c in chains) + 1)
        log(key, f'LOD{lod}', stats[f'LOD{lod}'], '%.0fs' % (time.time() - t0))
        # export
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True); rig.select_set(True)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.export_scene.gltf(filepath=os.path.join(folder, f'{key}_LOD{lod}.glb'), export_format='GLB',
                                  use_selection=True, export_image_format='JPEG', export_jpeg_quality=92,
                                  export_tangents=True, export_vertex_color='ACTIVE',
                                  export_skins=True, export_morph=True, export_morph_normal=True,
                                  export_animations=True, export_yup=True, export_apply=False)
        ob.hide_set(lod != 0); ob.hide_render = lod != 0
    for img in bpy.data.images:
        if img.filepath == '' and img.users:
            img.pack()
    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, f'{key}_source.blend'), compress=True)
    with open(os.path.join(folder, f'{key}_stats.json'), 'w') as fh:
        json.dump(stats, fh, indent=1)
    log(key, 'done', '%.0fs' % (time.time() - t0))
    return stats


if __name__ == '__main__':
    args = [a for a in sys.argv[1:]]
    lods = (0, 1, 2, 3)
    if '--lods' in args:
        i = args.index('--lods'); lods = tuple(int(x) for x in args[i + 1].split(',')); del args[i:i + 2]
    for k in args:
        build(k, lods)
