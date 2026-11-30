# SeaScan 3D seagrass models (9 species)

Procedural, high-poly, PBR-textured, rigged seagrass models of the 9 species in SeaScan:
*Enhalus acoroides, Thalassia hemprichii, Cymodocea rotundata, Cymodocea serrulata,
Halodule uninervis, Halodule pinifolia, Halophila ovalis, Halophila minor,
Syringodium isoetifolium*.

Morphology notes and uncertainties: `docs/species_reference.md`.
Geometry/skin/UV checks for every file: `exports/VALIDATION.md`.

## What's in `exports/<species>/`

| File | What it is |
|---|---|
| `<species>_LOD0.glb` | High-poly hero model (≈75k–290k triangles), full-res textures. Use for close-ups / zoom. |
| `<species>_LOD1.glb` | ≈15k–46k tris, half-res textures |
| `<species>_LOD2.glb` | ≈4k–12k tris, quarter-res textures |
| `<species>_LOD3.glb` | ≈1k–3k tris, 1/8-res textures, for far away / many instances |
| `<species>_source.blend` | Blender 5.3 source with all 4 LODs, the rig, the morph targets and the animation |
| `<species>_stats.json` | Vertex / face / triangle / edge / bone counts per LOD |
| `textures/` | Full-resolution PNG maps (see below) |

Every GLB contains:

* **Mesh**: quad-dominant topology with no n-gons. Triangles appear only in tube end caps. Every part (each leaf, sheath, rhizome, root, fibre) is a closed, **manifold/watertight** shell with outward normals. Leaves have real thickness and are not single planes.
* **UVs**: leaves are unwrapped straight, with the base at V=0 and the tip at V=1, so veins, streaks and ageing follow the leaf. Rhizome, roots, sheaths and fibres share one atlas (U regions: rhizome 0–0.4, root 0.4–0.6, sheath/stem/petiole 0.6–0.8, fibre 0.8–1). The atlas tiles along V, and **one V tile is one rhizome internode**, so a node scar lands on every node.
* **PBR material** (metal/rough): base colour (albedo), tangent-space normal map (OpenGL / +Y), and an ORM texture (R = ambient occlusion, G = roughness, B = metallic = 0).
* **Skeleton**: a `root` bone plus a 4–12 bone chain per leaf (per petiole+blade for *Halophila*). Skinning uses at most 2 influences per vertex, normalised. Bone Z faces the leaf's top surface, so rotating about X bends the leaf naturally.
* **Morph targets / blendshapes**: `current_sway_left`, `current_sway_right`, `wave_surge`, `low_tide_flattened`, `wilted`. All default to 0.
* **Animation**: `current_sway_loop`, a 4 s (24 fps) seamless loop with a travelling wave up each leaf.
* **Vertex colour** `COLOR_0` / `flex_mask`: 0 at the leaf base, 1 at the tip. It's 0 on rhizome and roots. Use it to drive a cheap vertex-shader sway when you don't want skinning.

## Texture maps (`textures/`)

For each species there is a `_leaf_` set and a `_rhizome_root_atlas_` set:
`albedo`, `normal_gl`, `ORM` (packed), plus separate `roughness`, `ao`, `metallic`, and a
16-bit `displacement` height map. The displacement map doubles as a bump map. Leaf
maps are 4096 px long (256–1024 px wide, matching how narrow the leaf is). *Halophila*
blades are 2048² / 1024², and atlases are 2048².

## Using them

* **Three.js**: `GLTFLoader`, then `mixer.clipAction(gltf.animations[0]).play()` for the sway. Set `mesh.morphTargetInfluences[i]` to blend in a pose. Swap LODs with `THREE.LOD`.
* **Blender**: open the `.blend`. The armature action and the shape keys are already wired up.
* **Unity / Unreal / Godot**: import the GLB (or export FBX from the `.blend`). The normal map is OpenGL convention, so flip green for DirectX/Unreal.

## Regenerating

Everything is generated from code (seeded, reproducible). Needs Python 3.13 + `pip install bpy numpy scipy pillow`.

```
python3 build.py <species_key>          # textures + LOD0-3 + rig + morphs + anim + GLB + .blend
python3 render.py <species_key>         # preview renders (Cycles)
python3 validate.py                     # writes exports/VALIDATION.md
```

Species parameters (sizes, vein counts, tip shapes, colours) are in `species.py`.
Geometry builders are in `common/geom.py`, texture synthesis is in `common/tex.py`.

## Honest limitations

* Textures are **procedurally generated**, not photo-scanned. They read well up close, but they aren't a photographic match to Mati City specimens.
* Leaf geometry is built by sweeping a thickened cross-section along a computed centreline. I didn't sculpt, voxel-remesh or retopologise it, so it never needs retopology. Each part is watertight, but parts overlap rather than being boolean-fused. For 3D printing, union them in your slicer, or in Blender use the Remesh/Boolean modifier.
* No flowers, fruits or seeds. The hollow air channels inside *Syringodium* leaves aren't modelled.
