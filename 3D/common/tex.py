"""Procedural PBR texture synthesis (numpy).  Arrays are stored V-up
(row 0 = V 0) and flipped when written, matching Blender/glTF UV space.
Normal maps use the OpenGL (+Y up) convention."""
import numpy as np
from PIL import Image


def _freq(h, w):
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    return fy, fx


def noise(h, w, sy, sx, seed=0):
    """Periodic gaussian-filtered noise, zero mean / unit std. sy,sx in pixels."""
    rng = np.random.default_rng(seed)
    F = np.fft.rfft2(rng.standard_normal((h, w)))
    fy, fx = _freq(h, w)
    F *= np.exp(-2 * np.pi ** 2 * ((sy * fy) ** 2 + (sx * fx) ** 2))
    n = np.fft.irfft2(F, s=(h, w))
    return (n - n.mean()) / (n.std() + 1e-12)


def fbm(h, w, sy, sx, octaves=4, seed=0, gain=0.5):
    out = np.zeros((h, w)); a = 1.0; tot = 0
    for o in range(octaves):
        out += a * noise(h, w, max(sy / 2 ** o, 0.5), max(sx / 2 ** o, 0.5), seed + 17 * o)
        tot += a; a *= gain
    return out / tot


def blur(img, sy, sx):
    F = np.fft.rfft2(img)
    fy, fx = _freq(*img.shape)
    F *= np.exp(-2 * np.pi ** 2 * ((sy * fy) ** 2 + (sx * fx) ** 2))
    return np.fft.irfft2(F, s=img.shape)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t[..., None]


def C(rgb):
    return np.array(rgb, float)


def normal_from_height(h, mm_u, mm_v, depth_mm, wrap=True):
    hh = h * depth_mm
    if wrap:
        gx = (np.roll(hh, -1, 1) - np.roll(hh, 1, 1)) / (2 * mm_u)
        gy = (np.roll(hh, -1, 0) - np.roll(hh, 1, 0)) / (2 * mm_v)
    else:
        gy, gx = np.gradient(hh, mm_v, mm_u)
    n = np.stack([-gx, -gy, np.ones_like(hh)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def cavity_ao(h, s, strength=2.5):
    d = blur(h, s, s) - h
    return np.clip(1 - strength * np.maximum(d, 0), 0.35, 1)


def save(path, arr, mode='RGB'):
    a = np.flipud(np.clip(arr, 0, 1))
    if a.ndim == 2:
        Image.fromarray((a * 255 + 0.5).astype(np.uint8), 'L').save(path)
    else:
        Image.fromarray((a * 255 + 0.5).astype(np.uint8), 'RGB').save(path)


# ------------------------------------------------------------------ strap leaf

def leaf_maps(sp, H, W, width_mm, length_mm, seed=1):
    """sp: dict of leaf appearance parameters (see species.py)."""
    v = (np.arange(H) + 0.5)[:, None] / H * np.ones((1, W))
    u = (np.arange(W) + 0.5)[None, :] / W * np.ones((H, 1))
    uc = 2 * u - 1
    mmu = width_mm / W; mmv = length_mm / H
    px = lambda mm_u, mm_v: (mm_v / mmv, mm_u / mmu)       # (sy, sx) in pixels

    coarse = fbm(H, W, *px(width_mm * 0.6, 25), 4, seed)
    mott = fbm(H, W, *px(1.2, 4.0), 4, seed + 1)
    stri = noise(H, W, *px(0.04, 2.5), seed + 2)

    base = C(sp['base']); col = np.empty((H, W, 3)); col[:] = base
    # pale sheathed base
    sv = sp.get('sheath_v', 0.06)
    col = lerp(C(sp.get('pale', (0.62, 0.70, 0.45))), col, ss(sv * 0.4, sv * 1.6, v + 0.01 * coarse))
    # young / mature tonal gradient
    col = lerp(col, C(sp.get('mature', base)), ss(0.15, 0.6, v))
    # ageing toward the tip
    age = ss(sp['age0'], 1.0, v + 0.06 * coarse) * sp.get('age_amt', 0.85)
    col = lerp(col, C(sp['old']), age)
    # necrotic tip
    tn = sp.get('tip_necro', 0.03)
    nec = ss(1 - tn - 0.015 * (coarse + 1), 1 - tn * 0.3, v)
    col = lerp(col, C(sp.get('necro', (0.33, 0.22, 0.10))), nec)

    # longitudinal veins
    nv = sp['n_veins']
    height = np.zeros((H, W))
    if nv > 0:
        pos = np.linspace(-1, 1, nv + 2)[1:-1] if nv > 1 else np.array([0.0])
        vw = sp.get('vein_w', 0.08) * 2 / (nv + 1)
        prof = np.zeros_like(uc)
        for p in pos:
            prof = np.maximum(prof, np.exp(-((uc - p) / vw) ** 2))
        height += 0.6 * prof
        col *= (1 + sp.get('vein_light', 0.07) * prof)[..., None]
    if sp.get('midvein', 0) > 0:
        mw = sp.get('mid_w', 0.06)
        if sp.get('mid_split'):
            # central vein splits into two near the tip
            off = 0.35 * ss(0.85, 0.97, v)
            prof = np.maximum(np.exp(-((uc - off) / mw) ** 2), np.exp(-((uc + off) / mw) ** 2))
        else:
            prof = np.exp(-(uc / mw) ** 2)
        height += sp['midvein'] * prof
        mc = C(sp.get('mid_col', (0.10, 0.20, 0.06)))
        col = lerp(col, mc, prof * sp.get('mid_dark', 0.0))
        col *= (1 + 0.08 * prof * (sp.get('mid_dark', 0) == 0))[..., None]
    # fine striation & mottling
    col *= (1 + 0.035 * stri + 0.05 * mott)[..., None]
    height += 0.15 * stri

    # tannin cell streaks (short red-brown dashes)
    if sp.get('tannin', 0) > 0:
        rng = np.random.default_rng(seed + 9)
        imp = (rng.random((H, W)) < sp['tannin'] * 1e-4).astype(float)
        dash = blur(imp, *px(0.09, 0.55))
        dash /= dash.max() + 1e-12
        m = ss(0.12, 0.45, dash) * ss(0.1, 0.3, v)
        col = lerp(col, C(sp.get('tannin_col', (0.42, 0.16, 0.08))), m * 0.85)
        height -= 0.05 * m

    # epiphyte film on older tissue
    epi = sp.get('epi', 0.0)
    if epi > 0:
        e = fbm(H, W, *px(0.8, 1.2), 5, seed + 4)
        grit = noise(H, W, *px(0.05, 0.05), seed + 5)
        e2 = noise(H, W, *px(0.25, 0.35), seed + 6)
        cov = ss(1.0 - epi * 1.6, 1.4 - epi * 1.6, 0.7 * e + 0.3 * e2 + 1.2 * ss(0.4, 1.0, v) - 0.7)
        cov *= ss(0.25, 0.6, v)
        col = lerp(col, C(sp.get('epi_col', (0.60, 0.58, 0.44))), cov * (0.35 + 0.25 * grit))
        height += cov * (0.35 + 0.25 * grit)
    else:
        cov = np.zeros((H, W))

    height -= height.min(); height /= height.max() + 1e-12
    rough = np.clip(sp.get('rough', 0.38) + 0.12 * age + 0.4 * cov + 0.03 * mott, 0.2, 0.95)
    ao = cavity_ao(height, 3, 1.5)
    nrm = normal_from_height(height, mmu, mmv, sp.get('relief_mm', 0.06), wrap=False)
    return dict(albedo=np.clip(col, 0, 1), height=height, rough=rough, ao=ao, normal=nrm)


# ------------------------------------------------------------------ Halophila paddle blade

def blade_maps(sp, H, W, width_mm, length_mm, seed=3):
    v = (np.arange(H) + 0.5)[:, None] / H * np.ones((1, W))
    u = (np.arange(W) + 0.5)[None, :] / W * np.ones((H, 1))
    uc = 2 * u - 1; au = np.abs(uc)
    mmu = width_mm / W; mmv = length_mm / H
    px = lambda mm_u, mm_v: (mm_v / mmv, mm_u / mmu)
    # physical half width at each v (ellipse), mm
    hwmm = width_mm / 2 * np.sqrt(np.clip(1 - (2 * v - 1) ** 2, 0.02, 1))
    xmm = uc * hwmm                                      # physical across coordinate
    ymm = v * length_mm
    base = C(sp['base'])
    col = np.empty((H, W, 3)); col[:] = base
    mott = fbm(H, W, *px(0.6, 0.6), 4, seed)
    col = lerp(col, C(sp.get('edge', base * 0.85)), ss(0.55, 1.0, au))
    height = np.zeros((H, W))
    # midrib
    mid = np.exp(-(xmm / sp.get('mid_w_mm', 0.18)) ** 2) * ss(0.0, 0.05, v) * (1 - ss(0.93, 1.0, v))
    # intramarginal vein, follows outline inside margin
    im = np.exp(-((au - 0.86) * hwmm / 0.06) ** 2) * ss(0.04, 0.12, v) * (1 - ss(0.92, 0.99, v))
    # cross veins: n pairs, ascending from midrib to intramarginal vein
    cv = np.zeros((H, W))
    n = sp['cross_pairs']
    for k in range(n):
        yk = (0.12 + 0.76 * (k + 0.5) / n) * length_mm
        yy = yk + sp.get('cv_slope', 0.55) * np.abs(xmm)
        cv = np.maximum(cv, np.exp(-((ymm - yy) / sp.get('cv_w_mm', 0.045)) ** 2) * (au < 0.87))
    veins = np.maximum(np.maximum(mid, im * 0.8), cv * 0.7)
    height += veins
    col = lerp(col, C(sp.get('vein_col', base * 1.25)), veins * 0.55)
    col *= (1 + 0.06 * mott)[..., None]
    # light epiphyte specks
    sp_ = noise(H, W, *px(0.05, 0.05), seed + 2)
    spk = ss(2.2, 2.8, sp_)
    col = lerp(col, C((0.7, 0.68, 0.58)), spk * sp.get('epi', 0.3))
    height += 0.3 * spk * sp.get('epi', 0.3)
    height += 0.05 * mott
    height -= height.min(); height /= height.max() + 1e-12
    rough = np.clip(0.33 + 0.05 * mott + 0.3 * spk, 0.2, 0.9)
    ao = cavity_ao(height, 3, 1.2)
    nrm = normal_from_height(height, mmu, mmv, sp.get('relief_mm', 0.03), wrap=False)
    return dict(albedo=np.clip(col, 0, 1), height=height, rough=rough, ao=ao, normal=nrm)


# ------------------------------------------------------------------ rhizome / root / sheath / fibre atlas
# U regions: rhizome [0,.4) root [.4,.6) sheath/stem [.6,.8) fibre [.8,1]
REGIONS = dict(rhizome=(0.0, 0.4), root=(0.4, 0.6), sheath=(0.6, 0.8), fibre=(0.8, 1.0))


def _region(kind, sp, H, w, circ_mm, tile_mm, seed):
    mmu = circ_mm / w; mmv = tile_mm / H
    px = lambda mm_u, mm_v: (mm_v / mmv, mm_u / mmu)
    v = (np.arange(H) + 0.5)[:, None] / H * np.ones((1, w))
    stri = noise(H, w, *px(0.06, 1.5), seed)
    mott = fbm(H, w, *px(1.0, 2.0), 4, seed + 1)
    fine = noise(H, w, *px(0.03, 0.03), seed + 2)
    col = np.empty((H, w, 3)); col[:] = C(sp['col'])
    height = 0.25 * stri + 0.1 * mott
    if kind in ('rhizome', 'sheath'):
        # node / sheath scar ring at the tile boundary (v=0 == v=1)
        d = np.minimum(v, 1 - v) * tile_mm
        ring = np.exp(-(d / sp.get('scar_w_mm', 0.35)) ** 2) * sp.get('scar', 1.0)
        ring *= (0.85 + 0.15 * noise(H, w, *px(0.5, 0.2), seed + 3))
        col = lerp(col, C(sp.get('scar_col', (0.25, 0.17, 0.10))), ring * 0.8)
        height += 0.9 * ring
        col = lerp(col, C(sp.get('col2', sp['col'])), ss(-0.5, 1.0, mott) * 0.6)
    if kind == 'root':
        hair = ss(1.6, 2.4, fine)
        col = lerp(col, C((0.85, 0.82, 0.72)), hair * 0.5)
        height += 0.4 * hair
    if kind == 'fibre':
        strands = noise(H, w, *px(0.03, 3.0), seed + 4)
        col *= (1 + 0.25 * strands)[..., None]
        height += 0.6 * strands
    col *= (1 + 0.05 * stri + 0.06 * mott)[..., None]
    height -= height.min(); height /= height.max() + 1e-12
    rough = np.clip(sp.get('rough', 0.6) + 0.05 * mott, 0.2, 0.95)
    nrm = normal_from_height(height, mmu, mmv, sp.get('relief_mm', 0.08), wrap=True)
    return col, height, rough, nrm


def atlas_maps(spec, S=2048, seed=7):
    """spec: dict kind -> dict(col, circ_mm, tile_mm, ...)."""
    cols, hs, rs, ns = [], [], [], []
    for i, (kind, (a, b)) in enumerate(REGIONS.items()):
        w = int(round(b * S)) - int(round(a * S))
        c, h, r, n = _region(kind, spec[kind], S, w, spec[kind]['circ_mm'], spec[kind]['tile_mm'], seed + 31 * i)
        cols.append(c); hs.append(h); rs.append(r); ns.append(n)
    col = np.concatenate(cols, 1); h = np.concatenate(hs, 1)
    r = np.concatenate(rs, 1); n = np.concatenate(ns, 1)
    ao = cavity_ao(h, 3, 1.3)
    return dict(albedo=np.clip(col, 0, 1), height=h, rough=r, ao=ao, normal=n)


def write_set(maps, folder, prefix):
    import os
    os.makedirs(folder, exist_ok=True)
    paths = {}
    paths['albedo'] = f'{folder}/{prefix}_albedo.png'; save(paths['albedo'], maps['albedo'])
    paths['normal'] = f'{folder}/{prefix}_normal_gl.png'; save(paths['normal'], maps['normal'])
    paths['height'] = f'{folder}/{prefix}_displacement.png'
    Image.fromarray((np.flipud(maps['height']) * 65535).astype(np.uint16)).save(paths['height'])
    orm = np.stack([maps['ao'], maps['rough'], np.zeros_like(maps['ao'])], -1)
    paths['orm'] = f'{folder}/{prefix}_ORM.png'; save(paths['orm'], orm)
    paths['rough'] = f'{folder}/{prefix}_roughness.png'; save(paths['rough'], maps['rough'])
    paths['ao'] = f'{folder}/{prefix}_ao.png'; save(paths['ao'], maps['ao'])
    paths['metal'] = f'{folder}/{prefix}_metallic.png'; save(paths['metal'], np.zeros_like(maps['ao']))
    return paths
