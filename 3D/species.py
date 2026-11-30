"""Species definitions and plant assembly (units: metres).

Morphology values follow standard Indo-Pacific seagrass field guides
(e.g. Waycott et al. 2004 "A Guide to Tropical Seagrasses of the Indo-West
Pacific"; Fortes 1989 "Seagrasses: a resource unknown in the ASEAN region").
They are representative mid-range values, see docs/species_reference.md."""
import numpy as np
from common.geom import (Part, integrate_spine, path_spine, line_spine, build_blade,
                         build_tube, smoothstep, unit)
from common.tex import REGIONS

MM = 1e-3
CM = 1e-2

# ----------------------------------------------------------------- tip outlines

def tri(x):
    return 1 - 2 * np.abs((x % 1.0) - 0.5)          # 0 at integers, 1 at half


def tip_fn(kind, hw, L, teeth=0, tooth=0.0, round_k=1.0, seed=0):
    r = round_k * hw / L
    rng = np.random.default_rng(seed)
    jit = rng.uniform(0.6, 1.0, 64)

    def rounded(u):
        return 1 - r * (1 - np.sqrt(np.clip(1 - u ** 2, 0, 1)))
    if kind == 'round':
        return rounded
    if kind == 'serrate':          # Cymodocea serrulata, Thalassia (fine)
        a = tooth / L
        def f(u):
            k = np.clip(((u + 1) / 2 * teeth).astype(int), 0, 63)
            return rounded(u) - a * jit[k] * tri((u + 1) / 2 * teeth)
        return f
    if kind == 'trident':          # Halodule uninervis
        d = tooth / L      # V-shaped notches between 3 teeth; central tooth a bit shorter
        return lambda u: 1 - d * np.clip(tri(u + 1.0), 0, 1) ** 0.8 - 0.3 * d * (1 - u ** 2)
    if kind == 'point':
        return lambda u: np.ones_like(u)
    raise ValueError(kind)


# ----------------------------------------------------------------- species table

SPECIES = {
    'enhalus_acoroides': dict(
        title='Enhalus acoroides', kind='strap',
        rhizome=dict(L=10 * CM, r=7 * MM, internode=6 * MM, bristles=True),
        shoots=[dict(at=0.30, leaves=[0.62, 0.78, 0.86, 0.70]), dict(at=0.78, leaves=[0.52, 0.66, 0.58])],
        stem_h=0.0, sheath_h=4 * CM, sheath_r=10 * MM, sheath_ratio=0.55, sheath_flare=0.15,
        leaf=dict(W=15 * MM, th=0.7 * MM, tip='round', round_k=1.6, curl=0.30, curl_pow=6,
                  veins=24, ridge=0.06 * MM, bend=(0.25, 0.9), lateral=(-0.08, 0.08), twist=(-0.6, 0.6),
                  Nu=40, Nv=170, spread=0.13),
        roots=dict(per_node=(0, 1), every=1, L=(7 * CM, 13 * CM), r=2.2 * MM, branch=0),
        leaf_tex=dict(base=(0.25, 0.38, 0.15), mature=(0.22, 0.34, 0.13), old=(0.42, 0.42, 0.20), age_amt=0.7,
                      necro=(0.28, 0.19, 0.09), pale=(0.62, 0.66, 0.42), sheath_v=0.07,
                      age0=0.55, tip_necro=0.035, n_veins=26, vein_w=0.10, vein_light=0.06,
                      epi=0.22, epi_col=(0.50, 0.50, 0.36), rough=0.40, relief_mm=0.09),
        atlas=dict(rhizome=dict(col=(0.20, 0.14, 0.08), col2=(0.13, 0.09, 0.06), scar_col=(0.08, 0.06, 0.04), rough=0.7),
                   root=dict(col=(0.70, 0.64, 0.50), rough=0.65),
                   sheath=dict(col=(0.20, 0.16, 0.10), col2=(0.12, 0.10, 0.07), scar=0.5, rough=0.7),
                   fibre=dict(col=(0.06, 0.05, 0.04), rough=0.85)),
        leaf_tex_px=(1024, 4096)),

    'thalassia_hemprichii': dict(
        title='Thalassia hemprichii', kind='strap',
        rhizome=dict(L=13 * CM, r=2.4 * MM, internode=4 * MM, bump=0.03),
        shoots=[dict(at=0.18, leaves=[0.13, 0.19, 0.22, 0.16]), dict(at=0.52, leaves=[0.15, 0.21, 0.17]),
                dict(at=0.86, leaves=[0.10, 0.15, 0.12])],
        stem_h=1.6 * CM, stem_r=1.6 * MM, sheath_h=2.2 * CM, sheath_r=5.5 * MM, sheath_ratio=0.45, sheath_flare=0.1,
        leaf=dict(W=9 * MM, th=0.35 * MM, tip='serrate', teeth=14, tooth=0.12 * MM, round_k=1.2,
                  curl=0.05, curl_pow=2, veins=12, ridge=0.025 * MM, bend=(0.3, 0.9),
                  lateral=(0.18, 0.35), twist=(-0.3, 0.3), Nu=30, Nv=150, spread=0.18, sickle=True),
        roots=dict(per_node=(1, 1), every=3, L=(5 * CM, 9 * CM), r=0.9 * MM, branch=2),
        leaf_tex=dict(base=(0.30, 0.45, 0.18), mature=(0.27, 0.42, 0.16), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.72, 0.50), sheath_v=0.08, age0=0.62, tip_necro=0.02,
                      n_veins=12, vein_w=0.08, vein_light=0.05, tannin=3.0, tannin_col=(0.45, 0.15, 0.08),
                      epi=0.30, rough=0.38, relief_mm=0.05),
        atlas=dict(rhizome=dict(col=(0.58, 0.50, 0.36), col2=(0.48, 0.40, 0.28), scar_col=(0.20, 0.13, 0.08), scar=1.0, scar_w_mm=0.3, rough=0.55),
                   root=dict(col=(0.78, 0.74, 0.62), rough=0.6),
                   sheath=dict(col=(0.62, 0.62, 0.42), col2=(0.52, 0.50, 0.33), scar=0.5, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(1024, 4096)),

    'cymodocea_rotundata': dict(
        title='Cymodocea rotundata', kind='strap',
        rhizome=dict(L=14 * CM, r=1.2 * MM, internode=2.2 * CM),
        shoots=[dict(at=0.15, leaves=[0.08, 0.11, 0.10]), dict(at=0.47, leaves=[0.09, 0.12, 0.13, 0.10]),
                dict(at=0.79, leaves=[0.07, 0.10, 0.09])],
        stem_h=0.8 * CM, stem_r=0.9 * MM, sheath_h=2.2 * CM, sheath_r=2.4 * MM, sheath_ratio=0.5, sheath_flare=0.1,
        leaf=dict(W=3.2 * MM, th=0.22 * MM, tip='round', round_k=1.0, curl=0.04, curl_pow=2,
                  veins=11, ridge=0.012 * MM, bend=(0.3, 0.8), lateral=(-0.1, 0.1), twist=(-0.5, 0.5),
                  Nu=22, Nv=130, spread=0.2),
        roots=dict(per_node=(1, 3), every=1, L=(2.5 * CM, 6 * CM), r=0.35 * MM, branch=3),
        leaf_tex=dict(base=(0.36, 0.50, 0.21), mature=(0.32, 0.47, 0.19), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.70, 0.52), sheath_v=0.04, age0=0.65, tip_necro=0.015,
                      n_veins=11, vein_w=0.10, vein_light=0.05, epi=0.25, rough=0.36, relief_mm=0.03),
        atlas=dict(rhizome=dict(col=(0.80, 0.72, 0.62), col2=(0.70, 0.60, 0.50), scar_col=(0.40, 0.28, 0.18), rough=0.5),
                   root=dict(col=(0.82, 0.78, 0.66), rough=0.6),
                   sheath=dict(col=(0.66, 0.60, 0.46), col2=(0.55, 0.47, 0.36), scar=0.7, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(512, 4096)),

    'cymodocea_serrulata': dict(
        title='Cymodocea serrulata', kind='strap',
        rhizome=dict(L=15 * CM, r=1.5 * MM, internode=2.5 * CM),
        shoots=[dict(at=0.16, leaves=[0.09, 0.12, 0.11]), dict(at=0.50, leaves=[0.10, 0.13, 0.14, 0.11]),
                dict(at=0.83, leaves=[0.08, 0.11, 0.10])],
        stem_h=0.9 * CM, stem_r=1.0 * MM, sheath_h=2.0 * CM, sheath_r=4.5 * MM, sheath_ratio=0.4, sheath_flare=0.9,
        leaf=dict(W=7 * MM, th=0.28 * MM, tip='serrate', teeth=11, tooth=0.45 * MM, round_k=1.1,
                  curl=0.04, curl_pow=2, veins=15, ridge=0.018 * MM, bend=(0.3, 0.8),
                  lateral=(-0.1, 0.1), twist=(-0.4, 0.4), Nu=34, Nv=140, spread=0.22),
        roots=dict(per_node=(1, 3), every=1, L=(3 * CM, 7 * CM), r=0.4 * MM, branch=3),
        leaf_tex=dict(base=(0.33, 0.48, 0.19), mature=(0.30, 0.45, 0.17), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.68, 0.50), sheath_v=0.04, age0=0.62, tip_necro=0.015,
                      n_veins=15, vein_w=0.09, vein_light=0.05, epi=0.30, rough=0.37, relief_mm=0.035),
        atlas=dict(rhizome=dict(col=(0.76, 0.66, 0.56), col2=(0.64, 0.54, 0.44), scar_col=(0.36, 0.24, 0.16), rough=0.5),
                   root=dict(col=(0.82, 0.78, 0.66), rough=0.6),
                   sheath=dict(col=(0.60, 0.50, 0.42), col2=(0.50, 0.40, 0.34), scar=0.7, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(1024, 4096)),

    'halodule_uninervis': dict(
        title='Halodule uninervis', kind='strap',
        rhizome=dict(L=12 * CM, r=0.8 * MM, internode=1.8 * CM),
        shoots=[dict(at=0.12, leaves=[0.09, 0.12]), dict(at=0.40, leaves=[0.10, 0.13, 0.11]),
                dict(at=0.65, leaves=[0.08, 0.12]), dict(at=0.90, leaves=[0.07, 0.09])],
        stem_h=0.7 * CM, stem_r=0.6 * MM, sheath_h=1.6 * CM, sheath_r=1.7 * MM, sheath_ratio=0.5, sheath_flare=0.1,
        leaf=dict(W=2.4 * MM, th=0.18 * MM, tip='trident', tooth=0.4 * MM, veins=0, mid=1.0,
                  curl=0.03, curl_pow=2, ridge=0.0, bend=(0.3, 0.9), lateral=(-0.1, 0.1),
                  twist=(-0.6, 0.6), Nu=24, Nv=120, spread=0.22, midrib=0.03 * MM),
        roots=dict(per_node=(1, 4), every=1, L=(2 * CM, 5 * CM), r=0.22 * MM, branch=2),
        leaf_tex=dict(base=(0.35, 0.50, 0.21), mature=(0.31, 0.47, 0.19), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.70, 0.52), sheath_v=0.04, age0=0.65, tip_necro=0.01,
                      n_veins=0, midvein=1.0, mid_w=0.07, mid_dark=0.25, mid_col=(0.17, 0.30, 0.10),
                      epi=0.2, rough=0.36, relief_mm=0.025),
        atlas=dict(rhizome=dict(col=(0.80, 0.74, 0.62), col2=(0.70, 0.62, 0.50), scar_col=(0.35, 0.25, 0.16), rough=0.5),
                   root=dict(col=(0.84, 0.80, 0.68), rough=0.6),
                   sheath=dict(col=(0.66, 0.62, 0.48), col2=(0.56, 0.50, 0.38), scar=0.6, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(512, 4096)),

    'halodule_pinifolia': dict(
        title='Halodule pinifolia', kind='strap',
        rhizome=dict(L=11 * CM, r=0.6 * MM, internode=1.5 * CM),
        shoots=[dict(at=0.12, leaves=[0.07, 0.10]), dict(at=0.38, leaves=[0.09, 0.12, 0.10]),
                dict(at=0.64, leaves=[0.08, 0.11]), dict(at=0.90, leaves=[0.06, 0.08])],
        stem_h=0.6 * CM, stem_r=0.45 * MM, sheath_h=1.4 * CM, sheath_r=0.9 * MM, sheath_ratio=0.55, sheath_flare=0.1,
        leaf=dict(W=0.9 * MM, th=0.14 * MM, tip='serrate', teeth=5, tooth=0.05 * MM, round_k=1.0,
                  veins=0, mid=1.0, curl=0.02, curl_pow=2, ridge=0.0, bend=(0.4, 1.1),
                  lateral=(-0.15, 0.15), twist=(-0.8, 0.8), Nu=16, Nv=120, spread=0.25, midrib=0.025 * MM),
        roots=dict(per_node=(1, 3), every=1, L=(2 * CM, 4 * CM), r=0.18 * MM, branch=2),
        leaf_tex=dict(base=(0.33, 0.49, 0.19), mature=(0.30, 0.46, 0.18), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.70, 0.52), sheath_v=0.04, age0=0.65, tip_necro=0.01,
                      n_veins=0, midvein=1.0, mid_w=0.11, mid_dark=0.85, mid_col=(0.07, 0.13, 0.05),
                      mid_split=True, epi=0.2, rough=0.36, relief_mm=0.02),
        atlas=dict(rhizome=dict(col=(0.82, 0.76, 0.64), col2=(0.72, 0.64, 0.52), scar_col=(0.38, 0.27, 0.18), rough=0.5),
                   root=dict(col=(0.84, 0.80, 0.68), rough=0.6),
                   sheath=dict(col=(0.66, 0.62, 0.48), col2=(0.56, 0.50, 0.38), scar=0.6, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(256, 4096)),

    'halophila_ovalis': dict(
        title='Halophila ovalis', kind='paddle',
        rhizome=dict(L=10 * CM, r=0.7 * MM, internode=1.8 * CM),
        blade=dict(L=2.3 * CM, W=1.15 * CM, petiole=2.6 * CM, pet_r=0.45 * MM, th=0.16 * MM,
                   Nu=40, Nv=60, cross_pairs=14),
        roots=dict(per_node=(1, 1), every=1, L=(2 * CM, 5 * CM), r=0.25 * MM, branch=3),
        blade_tex=dict(base=(0.30, 0.47, 0.19), edge=(0.27, 0.42, 0.16), vein_col=(0.48, 0.62, 0.33),
                       cross_pairs=14, cv_slope=0.6, cv_w_mm=0.05, mid_w_mm=0.2, epi=0.35, relief_mm=0.03),
        atlas=dict(rhizome=dict(col=(0.80, 0.78, 0.64), col2=(0.70, 0.68, 0.54), scar_col=(0.45, 0.40, 0.28), rough=0.45),
                   root=dict(col=(0.86, 0.84, 0.74), rough=0.6),
                   sheath=dict(col=(0.52, 0.62, 0.36), col2=(0.46, 0.56, 0.30), scar=0.0, rough=0.4),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(2048, 2048)),

    'halophila_minor': dict(
        title='Halophila minor', kind='paddle',
        rhizome=dict(L=7.5 * CM, r=0.45 * MM, internode=1.2 * CM),
        blade=dict(L=1.1 * CM, W=0.55 * CM, petiole=1.3 * CM, pet_r=0.3 * MM, th=0.12 * MM,
                   Nu=30, Nv=44, cross_pairs=6),
        roots=dict(per_node=(1, 1), every=1, L=(1.5 * CM, 3 * CM), r=0.18 * MM, branch=2),
        blade_tex=dict(base=(0.31, 0.48, 0.20), edge=(0.28, 0.43, 0.17), vein_col=(0.48, 0.62, 0.33),
                       cross_pairs=6, cv_slope=0.6, cv_w_mm=0.035, mid_w_mm=0.12, epi=0.3, relief_mm=0.02),
        atlas=dict(rhizome=dict(col=(0.80, 0.78, 0.64), col2=(0.70, 0.68, 0.54), scar_col=(0.45, 0.40, 0.28), rough=0.45),
                   root=dict(col=(0.86, 0.84, 0.74), rough=0.6),
                   sheath=dict(col=(0.52, 0.62, 0.36), col2=(0.46, 0.56, 0.30), scar=0.0, rough=0.4),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(1024, 1024)),

    'syringodium_isoetifolium': dict(
        title='Syringodium isoetifolium', kind='terete',
        rhizome=dict(L=14 * CM, r=1.2 * MM, internode=2.6 * CM),
        shoots=[dict(at=0.15, leaves=[0.14, 0.19]), dict(at=0.48, leaves=[0.17, 0.22, 0.15]),
                dict(at=0.82, leaves=[0.12, 0.16])],
        stem_h=0.9 * CM, stem_r=0.8 * MM, sheath_h=2.4 * CM, sheath_r=1.9 * MM, sheath_ratio=0.65, sheath_flare=0.1,
        leaf=dict(R=0.75 * MM, bend=(0.5, 1.2), lateral=(-0.1, 0.1), twist=(0, 0), Nr=20, Nv=170, spread=0.25),
        roots=dict(per_node=(1, 3), every=1, L=(2.5 * CM, 6 * CM), r=0.3 * MM, branch=3),
        leaf_tex=dict(base=(0.31, 0.47, 0.20), mature=(0.28, 0.44, 0.18), old=(0.46, 0.48, 0.22), age_amt=0.55,
                      pale=(0.70, 0.70, 0.52), sheath_v=0.04, age0=0.66, tip_necro=0.02,
                      n_veins=6, vein_w=0.10, vein_light=0.05, epi=0.25, rough=0.36, relief_mm=0.03),
        atlas=dict(rhizome=dict(col=(0.80, 0.72, 0.62), col2=(0.70, 0.60, 0.50), scar_col=(0.40, 0.28, 0.18), rough=0.5),
                   root=dict(col=(0.82, 0.78, 0.66), rough=0.6),
                   sheath=dict(col=(0.64, 0.60, 0.46), col2=(0.55, 0.48, 0.36), scar=0.7, rough=0.5),
                   fibre=dict(col=(0.3, 0.22, 0.14), rough=0.6)),
        leaf_tex_px=(256, 4096)),
}

LOD_RES = {0: 1.0, 1: 0.42, 2: 0.2, 3: 0.09}


def R(n, f, lo=3):
    return max(lo, int(round(n * f)))


# ----------------------------------------------------------------- assembly

class Plant:
    def __init__(self):
        self.part = Part()
        self.elements = []        # dict(spine, s0, nb)

    def add(self, p, mat, elem=None):
        self.part.extend(p, mat=mat, elem=elem)


def atlas_u(kind):
    return REGIONS[kind]


def build_plant(key, lod=0, pose=None, seed=11):
    sp = SPECIES[key]
    f = LOD_RES[lod]
    rng = np.random.default_rng(seed)          # topology/random draws are pose-independent
    pl = Plant()
    pose = pose or {}
    cur = pose.get('current'); cs = pose.get('strength', 0.0); zmin = pose.get('zmin')

    rz = sp['rhizome']
    # ---- rhizome path (slightly meandering, origin at base)
    n_ctrl = 8
    xs = np.linspace(0, rz['L'], n_ctrl)
    ys = np.cumsum(rng.normal(0, rz['L'] * 0.03, n_ctrl)); ys -= ys[0]
    zs = rz['r'] + np.cumsum(rng.normal(0, rz['L'] * 0.008, n_ctrl)); zs -= zs[0] - rz['r']
    rs = path_spine(np.stack([xs, ys, zs], -1), n=300)
    inode = rz['internode']
    nodes = np.arange(inode, rs.L - inode * 0.5, inode)
    r0 = rz['r']

    def bump(s, ang):
        d = np.abs(((s + inode / 2) % inode) - inode / 2)
        return rz.get('bump', 0.10) * np.exp(-(d / (0.06 * inode + 0.25 * r0)) ** 2) + 0.02 * np.sin(ang * 3 + s * 400)
    Nr_rh = R(28 if r0 > 2 * MM else 18, f, 5)
    Ns_rh = R(int(rs.L / min(inode, 8 * r0) * 14) + 20, f, 8)
    pl.add(build_tube(rs, lambda t: r0 * (0.92 + 0.08 * smoothstep(0, 0.1, t)), Nr_rh, Ns_rh,
                      uv_u=atlas_u('rhizome'), v_tile=inode, cap0='round', cap1='round',
                      bump=bump if lod < 2 else None), mat=1)

    # ---- roots at nodes
    ro = sp['roots']
    for ni, s_n in enumerate(nodes):
        if ni % ro['every']:
            continue
        nroot = rng.integers(ro['per_node'][0], ro['per_node'][1] + 1)
        P, T, B, Nn = rs.at(np.array([s_n]))
        for k in range(nroot):
            L = rng.uniform(*ro['L'])
            d = unit(np.array([rng.normal(0, 0.45), rng.normal(0, 0.45), -1.0]))
            pts = [P[0] - np.array([0, 0, r0 * 0.6])]
            for q in range(10):
                d = unit(d + rng.normal(0, 0.18, 3) + np.array([0, 0, -0.15]))
                pts.append(pts[-1] + d * L / 10)
            sp_r = path_spine(pts, n=80)
            rr = ro['r'] * rng.uniform(0.8, 1.15)
            pl.add(build_tube(sp_r, lambda t, rr=rr: rr * (1 - 0.55 * t), R(12 if rr > 1 * MM else 8, f, 4),
                              R(int(sp_r.L / (6 * rr)) + 12, f, 5), uv_u=atlas_u('root'),
                              v_tile=max(6 * rr * 4, 2 * MM), cap0='flat', cap1='round'), mat=1)
            for b in range(ro.get('branch', 0) if lod < 3 else 0):
                sb = rng.uniform(0.25, 0.8) * sp_r.L
                Pb, Tb, Bb, Nb = sp_r.at(np.array([sb]))
                db = unit(Tb[0] + Bb[0] * rng.choice([-1, 1]) * rng.uniform(0.7, 1.4) + rng.normal(0, 0.2, 3))
                Lb = L * rng.uniform(0.15, 0.35)
                ptsb = [Pb[0]]
                for q in range(6):
                    db = unit(db + rng.normal(0, 0.25, 3) + np.array([0, 0, -0.2]))
                    ptsb.append(ptsb[-1] + db * Lb / 6)
                sbp = path_spine(ptsb, n=40)
                rb = rr * 0.35
                pl.add(build_tube(sbp, lambda t, rb=rb: rb * (1 - 0.5 * t), R(6, f, 4), R(16, f, 4),
                                  uv_u=atlas_u('root'), v_tile=2 * MM, cap0='flat', cap1='round'), mat=1)

    if sp['kind'] == 'paddle':
        _halophila(pl, sp, rs, nodes, f, lod, rng, cur, cs, zmin)
    else:
        _shoots(pl, sp, rs, f, lod, rng, cur, cs, zmin)

    if rz.get('bristles'):
        _enhalus_fibres(pl, sp, rs, f, lod, rng)
    return pl


def _shoots(pl, sp, rs, f, lod, rng, cur, cs, zmin):
    lf = sp['leaf']
    r0 = sp['rhizome']['r']
    for sh in sp['shoots']:
        s_n = sh['at'] * rs.L
        P, T, B, N = rs.at(np.array([s_n]))
        base = P[0] + np.array([0, 0, r0 * 0.7])
        up = unit(np.array([rng.normal(0, 0.08), rng.normal(0, 0.08), 1.0]))
        az = rng.uniform(0, np.pi)
        fanB = unit(np.array([np.cos(az), np.sin(az), 0.0]))
        # erect stem (with dense leaf scars)
        if sp.get('stem_h', 0) > 0:
            st = line_spine(base - up * r0 * 0.5, up, sp['stem_h'] + r0 * 0.5, fanB)
            pl.add(build_tube(st, sp['stem_r'], R(14, f, 5), R(int(sp['stem_h'] / (1 * MM)) + 8, f, 4),
                              uv_u=atlas_u('rhizome'), v_tile=2.5 * MM, cap0='flat', cap1='flat'), mat=1)
            base = base + up * sp['stem_h']
        # sheath (flattened tube enclosing leaf bases)
        sh_h = sp['sheath_h']; srx = sp['sheath_r']; flare = sp['sheath_flare']
        ss_ = line_spine(base - up * 1 * MM, up, sh_h, fanB)
        pl.add(build_tube(ss_, lambda t: srx * (1 - flare * 0.5 + flare * t) * (1 - 0.25 * smoothstep(0.85, 1, t)),
                          R(28, f, 6), R(int(sh_h / (1 * MM)) + 10, f, 4),
                          uv_u=atlas_u('sheath'), v_tile=sh_h, ratio=sp['sheath_ratio'],
                          cap0='flat', cap1='flat'), mat=1)
        nl = len(sh['leaves'])
        fanN = np.cross(up, fanB)
        for i, Lr in enumerate(sh['leaves']):
            c = i - (nl - 1) / 2
            L = Lr * rng.uniform(0.95, 1.05) + sh_h
            seed = int(rng.integers(1e9))
            bend = rng.uniform(*lf['bend']) * rng.choice([-1, 1])
            lat = rng.uniform(*lf['lateral'])
            if lf.get('sickle'):
                lat = lat * np.sign(c if c != 0 else 1)
            tw = rng.uniform(*lf['twist'])
            spread = c * lf['spread'] + rng.normal(0, 0.04)
            o = base + fanN * c * (lf.get('th', 0.3 * MM) * 2.2 if sp['kind'] != 'terete' else lf['R'] * 2.1)
            nsp = 500 if lod == 0 else 250
            spine = integrate_spine(o, up, fanB, L, n=nsp, bend=bend, bend_pow=1.6, lateral=lat, twist=tw,
                                    current=cur, cur_strength=cs, cur_start=sh_h, s_free=sh_h * 0.9,
                                    spread=spread, spread_len=min(0.02, 0.25 * L), wobble=0.15, seed=seed,
                                    zmin=zmin)
            eid = len(pl.elements)
            pl.elements.append(dict(spine=spine, s0=sh_h * 0.85, nb=int(np.clip(round((L - sh_h) / 0.03), 4, 12))))
            if sp['kind'] == 'terete':
                Rr = lf['R']
                p = build_tube(spine, lambda t: Rr * (1 - 0.15 * t) * (1 - smoothstep(0.9, 1.0, t) * 0.85),
                               R(lf['Nr'], f, 4), R(lf['Nv'], f, 6), uv_u=(0, 1), v_tile=L,
                               cap0='flat', cap1='round', elem=eid, flex_from=sh_h)
            else:
                p = _strap(spine, L, lf, f, lod, eid, sh_h, seed)
            pl.add(p, mat=0, elem=eid)


def _strap(spine, L, lf, f, lod, eid, sh_h, seed):
    W = lf['W']; hw0 = W / 2
    Nu = R(lf['Nu'], f, 3); Nv = R(lf['Nv'], f, 5)
    lend = tip_fn(lf['tip'], hw0, L, teeth=lf.get('teeth', 0), tooth=lf.get('tooth', 0),
                  round_k=lf.get('round_k', 1.0), seed=seed)
    hw = lambda t: hw0 * (0.82 + 0.18 * smoothstep(0.0, 0.06, t))
    th0 = lf['th']
    thick = lambda t: th0 * (1.0 - 0.35 * t)
    cp = lf.get('curl_pow', 2)
    curl = lambda U, t: lf['curl'] * hw0 * np.abs(U) ** cp * (0.4 + 0.6 * smoothstep(0, 0.1, t))
    ridge = None
    if lod == 0:
        if lf.get('veins', 0) and lf.get('ridge', 0) and Nu >= 1.6 * lf['veins']:
            pos = np.linspace(-1, 1, lf['veins'] + 2)[1:-1]
            vw = 0.9 / (lf['veins'] + 1)
            amp = lf['ridge']
            ridge = lambda U: amp * np.max(np.exp(-((U[..., None] - pos) / vw) ** 2), -1)
        elif lf.get('midrib'):
            amp = lf['midrib']
            ridge = lambda U: amp * np.exp(-(U / 0.22) ** 2)
    return build_blade(spine, L, hw, thick, Nu, Nv, lend=lend, curl=curl, ridge=ridge,
                       elem=eid, flex_start=sh_h / L)


def _halophila(pl, sp, rs, nodes, f, lod, rng, cur, cs, zmin):
    bl = sp['blade']; r0 = sp['rhizome']['r']
    for ni, s_n in enumerate(nodes):
        P, T, B, N = rs.at(np.array([s_n]))
        side = unit(np.cross(np.array([0, 0, 1.0]), T[0]))
        # scale leaves (two small translucent scales at the node)
        for sgn in (-1, 1):
            if lod >= 2:
                break
            d0 = unit(np.array([0, 0, 1.0]) * 0.4 + side * sgn)
            scs = integrate_spine(P[0] + np.array([0, 0, r0 * 0.3]), d0, T[0], 2.2 * MM, n=40, bend=-0.6 * sgn)
            pl.add(build_blade(scs, 2.2 * MM, lambda t: 1.0 * MM * np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0.08, 1)),
                               lambda t: 0.06 * MM, R(10, f, 3), R(10, f, 3), uv_rect=(0.5, 0.0, 0.55, 0.05)), mat=0)
        if ni == len(nodes) - 1 and len(nodes) > 3:
            continue        # youngest node at the apex: no leaves yet
        scale = 1.0 if ni > 0 else 0.75
        for sgn in (-1, 1):
            Lp = bl['petiole'] * rng.uniform(0.85, 1.15) * scale
            Lb = bl['L'] * rng.uniform(0.9, 1.1) * scale
            Wb = bl['W'] * rng.uniform(0.9, 1.1) * scale
            tilt = rng.uniform(0.35, 0.6)
            T0 = unit(np.array([0, 0, 1.0]) * np.cos(tilt) + side * sgn * np.sin(tilt) + T[0] * rng.normal(0, 0.2))
            B0 = unit(np.cross(T0, np.array([0, 0, 1.0])) + 1e-6)
            L = Lp + Lb
            seed = int(rng.integers(1e9))
            bend = rng.uniform(0.9, 1.3)
            kw = dict(n=300 if lod == 0 else 150, bend_pow=2.2, current=cur, cur_strength=cs, cur_start=0.15 * L,
                      wobble=0.1, seed=seed, zmin=zmin, twist=rng.normal(0, 0.15))
            o = P[0] + np.array([0, 0, r0 * 0.5])
            spine = integrate_spine(o, T0, B0, L, bend=bend, **kw)
            if spine.N[-1][2] < 0:
                spine = integrate_spine(o, T0, -B0, L, bend=-bend, **kw)
            eid = len(pl.elements)
            pl.elements.append(dict(spine=spine, s0=0.1 * Lp, nb=5))
            pr = bl['pet_r']
            pl.add(build_tube(spine, lambda t: pr * (1 - 0.2 * t), R(10, f, 4), R(40, f, 6),
                              uv_u=atlas_u('sheath'), v_tile=4 * MM, s0=0.0, s1=Lp + 0.6 * MM,
                              cap0='flat', cap1='flat', elem=eid, flex_from=0.1 * Lp), mat=1, elem=eid)
            Nu = R(bl['Nu'], f, 4); Nv = R(bl['Nv'], f, 5)
            hwb = lambda t, Wb=Wb: np.maximum(Wb / 2 * np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0, 1)) ** 0.9 *
                                              (0.75 + 0.25 * smoothstep(0, 0.45, t)),
                                              np.where(t < 0.5, pr * 0.9, 0.04 * MM))
            th = bl['th']
            ridge = (lambda U, th=th: th * 0.6 * np.exp(-(U / 0.06) ** 2)) if lod == 0 else None
            curl = lambda U, t, Wb=Wb: 0.06 * Wb / 2 * U ** 2
            p = build_blade(spine, Lb, hwb, lambda t, th=th: th * (1 - 0.3 * np.abs(2 * t - 1)), Nu, Nv,
                            ridge=ridge, curl=curl, elem=eid, s_offset=Lp, flex_start=0.0)
            p.flex = smoothstep(0, L, p.s)
            pl.add(p, mat=0, elem=eid)


def _enhalus_fibres(pl, sp, rs, f, lod, rng):
    """Persistent black fibrous strands (remains of old leaf sheaths)."""
    r0 = sp['rhizome']['r']
    n = R(750, f, 12) if lod < 3 else 0
    for i in range(n):
        if rng.random() < 0.75:
            # around a shoot base, pointing up along the leaves
            sh = sp['shoots'][rng.integers(len(sp['shoots']))]
            P, T, B, N = rs.at(np.array([sh['at'] * rs.L + rng.normal(0, 0.01)]))
            ang = rng.uniform(0, 2 * np.pi)
            rr = sp['sheath_r'] * rng.uniform(0.9, 1.35)
            p0 = P[0] + np.array([np.cos(ang) * rr * 0.8, np.sin(ang) * rr * sp['sheath_ratio'], r0 * 0.3])
            d = unit(np.array([np.cos(ang) * 0.25, np.sin(ang) * 0.25, 1.0]))
            Lf = rng.uniform(1.5 * CM, 5.5 * CM)
        else:
            s = rng.uniform(0.02, 0.98) * rs.L
            P, T, B, N = rs.at(np.array([s]))
            ang = rng.uniform(-0.3, np.pi + 0.3)
            radial = B[0] * np.cos(ang) + N[0] * np.sin(ang)
            if radial[2] < -0.2:
                radial = -radial
            p0 = P[0] + radial * r0 * 0.95
            d = unit(radial * 0.6 + T[0] * rng.choice([-1, 1]) * 0.7 + np.array([0, 0, 0.3]))
            Lf = rng.uniform(0.8 * CM, 3.0 * CM)
        pts = [p0]
        for q in range(7):
            d = unit(d + rng.normal(0, 0.22, 3))
            pts.append(pts[-1] + d * Lf / 7)
        fs = path_spine(pts, n=30)
        rf = rng.uniform(0.15, 0.35) * MM
        pl.add(build_tube(fs, lambda t, rf=rf: rf * (1 - 0.7 * t), R(5, f, 3), R(10, f, 3),
                          uv_u=atlas_u('fibre'), v_tile=5 * MM, cap0='flat', cap1='flat'), mat=1)
