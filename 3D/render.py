"""Preview renders (Cycles CPU) for a built species.
usage: python3 render.py <species_key> [hero,tip,wire,base]"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from species import SPECIES, build_plant

HERE = os.path.dirname(os.path.abspath(__file__))


def setup(key):
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/exports/{key}/{key}_source.blend')
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(os.environ.get('SAMPLES', 64))
    sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = int(os.environ.get('RES', 1100))
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = -0.6
    rig = bpy.data.objects[f'{key}_rig']
    rig.data.pose_position = 'REST'
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            ob.hide_render = not ob.name.endswith('LOD0')
    # displacement (bump) for render from height maps
    for m in bpy.data.materials:
        if 'height_map' in m and m.name.endswith('LOD0'):
            nt = m.node_tree
            img = bpy.data.images.load(m['height_map'], check_existing=True)
            img.colorspace_settings.name = 'Non-Color'
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
            bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35
            bump.inputs['Distance'].default_value = 0.00008
            nt.links.new(t.outputs['Color'], bump.inputs['Height'])
            nm = [n for n in nt.nodes if n.type == 'NORMAL_MAP'][0]
            nt.links.new(nm.outputs['Normal'], bump.inputs['Normal'])
            bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
            nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    # world: soft blue-green water light
    w = bpy.data.worlds.new('water'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.05, 0.16, 0.20, 1); bg.inputs['Strength'].default_value = 0.8
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 1.6; sun.angle = 0.15
    sun.color = (1.0, 0.97, 0.9)
    so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
    so.rotation_euler = (0.6, 0.2, 0.9)
    fill = bpy.data.lights.new('fill', 'AREA'); fill.energy = 8; fill.size = 1.0; fill.color = (0.7, 0.9, 1.0)
    fo = bpy.data.objects.new('fill', fill); sc.collection.objects.link(fo)
    return sc


def ground(z, size=3.0):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0.05, 0, z))
    g = bpy.context.active_object
    m = bpy.data.materials.new('sand'); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 900; n.inputs['Detail'].default_value = 6
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].color = (0.16, 0.14, 0.11, 1); cr.color_ramp.elements[1].color = (0.30, 0.27, 0.22, 1)
    nt.links.new(n.outputs['Fac'], cr.inputs['Fac']); nt.links.new(cr.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.9
    bm = nt.nodes.new('ShaderNodeBump'); bm.inputs['Distance'].default_value = 0.0003
    nt.links.new(n.outputs['Fac'], bm.inputs['Height']); nt.links.new(bm.outputs['Normal'], b.inputs['Normal'])
    g.data.materials.append(m)
    return g


def camera(loc, target, lens=50, dof=None):
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('cam'); cam.lens = lens; cam.clip_start = 0.0005
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
    co.location = loc
    d = Vector(target) - Vector(loc)
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    if dof:
        cam.dof.use_dof = True; cam.dof.focus_distance = d.length; cam.dof.aperture_fstop = dof
    sc.camera = co
    fo = bpy.data.objects['fill']; dist = d.length
    fo.location = Vector(loc) + Vector((0, 0, 0.25 * dist)); fo.rotation_euler = (Vector(target) - fo.location).to_track_quat('-Z', 'Y').to_euler()
    fo.data.size = max(0.6 * dist, 0.002); fo.data.energy = 4.0 * dist ** 2
    return co


def wire_materials():
    for m in bpy.data.materials:
        if not m.name.endswith('LOD0'):
            continue
        nt = m.node_tree
        out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
        bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
        wf = nt.nodes.new('ShaderNodeWireframe'); wf.use_pixel_size = True; wf.inputs['Size'].default_value = 1.1
        em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1)
        mix = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(wf.outputs[0], mix.inputs[0]); nt.links.new(bsdf.outputs[0], mix.inputs[1])
        nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs['Surface'])


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('[render]', path, flush=True)


def main(key, which):
    os.makedirs(f'{HERE}/renders', exist_ok=True)
    plant = build_plant(key, 0)
    V = plant.part.V
    lo, hi = V.min(0), V.max(0); c = (lo + hi) / 2; ext = hi - lo
    # pick a representative leaf tip (longest free element)
    el = max(plant.elements, key=lambda e: e['spine'].L)
    tipP = el['spine'].P[-1]; tipN = el['spine'].N[-1]; tipT = el['spine'].T[-1]
    for w in which:
        sc = setup(key)
        g = ground(lo[2] - 0.001)
        if w == 'hero':
            d = max(ext) * 1.45
            camera((c[0] + d * 0.5, c[1] - d * 0.85, c[2] + d * 0.12), (c[0], c[1], c[2]), lens=50)
        elif w in ('tip', 'wire'):
            L = el['spine'].L
            wid = SPECIES[key].get('leaf', {}).get('W', SPECIES[key].get('blade', {}).get('W', 0.004))
            span = max(wid * 1.3, 3.5e-3)
            tgt = el['spine'].at(np.array([L - span * 0.35]))[0][0]
            loc = tgt + tipN * span * 2.2 - tipT * span * 0.6 + el['spine'].B[-1] * span * 0.5
            camera(tuple(loc), tuple(tgt), lens=50)
            g.hide_render = True
            if w == 'wire':
                wire_materials()
        elif w == 'base':
            sh = plant.elements[0]['spine'].P[0]
            span = max(ext[0] * 0.45, 0.02)
            camera((sh[0] + span * 0.7, sh[1] - span * 1.2, sh[2] + span * 0.35), (sh[0], sh[1], sh[2] - span * 0.1), lens=55)
        render(f'{HERE}/renders/{key}_{w}.png')


if __name__ == '__main__':
    key = sys.argv[1]
    which = sys.argv[2].split(',') if len(sys.argv) > 2 else ['hero', 'tip', 'wire', 'base']
    main(key, which)
