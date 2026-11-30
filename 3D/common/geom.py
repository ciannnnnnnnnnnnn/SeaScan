"""Pure-numpy procedural geometry for seagrass parts.

Every builder returns a Part: closed (watertight) quad-dominant shell with
per-loop UVs, per-vertex approximate normals, a per-vertex "element" id and
arclength (used for skinning), and a flex mask (0 at base -> 1 at tip).
"""
import numpy as np

# ----------------------------------------------------------------- utilities

def unit(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def rot(v, axis, ang):
    """Rodrigues rotation of vector(s) v about unit axis."""
    c, s = np.cos(ang), np.sin(ang)
    return v * c + np.cross(axis, v) * s + axis * (np.sum(v * axis, -1, keepdims=True)) * (1 - c)


def smoothstep(a, b, x):
    t = np.clip((x - a) / max(b - a, 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


class Part:
    def __init__(self):
        self.V = np.zeros((0, 3))
        self.N = np.zeros((0, 3))
        self.F = []          # list of tuples (3 or 4 vertex ids)
        self.UV = []         # list of tuples of (u,v) per loop
        self.mat = []        # material index per face
        self.elem = np.zeros(0, int)    # skin element id per vertex (-1 = rigid/root)
        self.s = np.zeros(0)            # arclength along element
        self.flex = np.zeros(0)         # flex mask 0..1

    def add(self, V, N, F, UV, mat, elem, s, flex):
        off = len(self.V)
        self.V = np.vstack([self.V, V])
        self.N = np.vstack([self.N, N])
        self.F += [tuple(int(i) + off for i in f) for f in F]
        self.UV += UV
        self.mat += [mat] * len(F)
        self.elem = np.concatenate([self.elem, np.full(len(V), elem) if np.isscalar(elem) else elem])
        self.s = np.concatenate([self.s, s])
        self.flex = np.concatenate([self.flex, flex])

    def extend(self, other, mat=None, elem=None):
        n0 = len(self.F)
        e = other.elem if elem is None else np.full(len(other.V), elem)
        self.add(other.V, other.N, other.F, other.UV, 0, e, other.s, other.flex)
        self.mat[n0:] = list(other.mat) if mat is None else [mat] * len(other.F)
        return self


def orient_shell(V, F):
    """Return F flipped if the shell's signed volume is negative."""
    vol = 0.0
    for f in F:
        a = V[f[0]]
        for k in range(1, len(f) - 1):
            vol += np.dot(a, np.cross(V[f[k]], V[f[k + 1]]))
    return F, vol < 0


# ----------------------------------------------------------------- spines

class Spine:
    """Arclength-sampled centreline with a moving frame (T, B, N).
    T tangent, B across the blade, N blade normal."""

    def __init__(self, P, T, B, N, L):
        self.P, self.T, self.B, self.N, self.L = P, T, B, N, L
        self.sv = np.linspace(0, L, len(P))

    def at(self, s):
        s = np.clip(s, 0, self.L)
        out = []
        for A in (self.P, self.T, self.B, self.N):
            out.append(np.stack([np.interp(s, self.sv, A[:, k]) for k in range(3)], -1))
        P, T, B, N = out
        T = unit(T); N = unit(N - T * np.sum(N * T, -1, keepdims=True)); B = np.cross(N, T)
        return P, T, B, N


def integrate_spine(origin, T0, B0, L, n=400, bend=0.0, bend_pow=1.0, lateral=0.0,
                    twist=0.0, current=None, cur_strength=0.0, cur_start=0.0,
                    wobble=0.0, wobble_freq=3.0, seed=0, zmin=None,
                    s_free=0.0, spread=0.0, spread_len=0.02):
    """Integrate a centreline.  bend (rad over full length) bows the leaf over its
    back face, lateral bends inside the blade plane (sickle), twist rotates blade.
    current: world vector the leaf is pulled toward (pose / sway)."""
    rng = np.random.default_rng(seed)
    T = unit(np.asarray(T0, float)); B = unit(np.asarray(B0, float) - T * np.dot(B0, T))
    N = np.cross(T, B)
    P = np.asarray(origin, float).copy()
    ds = L / (n - 1)
    ph = rng.uniform(0, 6.28, 2)
    Ps, Ts, Bs, Ns = [P.copy()], [T], [B], [N]
    for i in range(1, n):
        s = i * ds
        Lf = max(L - s_free, 1e-6)
        t = max(s - s_free, 0.0) / Lf
        free = 1.0 if s > s_free else 0.0
        # fan spread just above the sheath (about N, inside blade plane)
        if spread:
            a = spread * (smoothstep(s_free, s_free + spread_len, s) - smoothstep(s_free, s_free + spread_len, s - ds))
            T = rot(T, N, a); B = rot(B, N, a)
        # bow over (about B)
        k_b = bend * bend_pow * max(t, 1e-9) ** (bend_pow - 1) / Lf if bend else 0.0
        a = free * (k_b * ds + wobble * np.sin(wobble_freq * 6.283 * t + ph[0]) * ds / Lf)
        T = rot(T, B, a); N = rot(N, B, a)
        # sickle (about N)
        if lateral:
            a = free * lateral / Lf * ds
            T = rot(T, N, a); B = rot(B, N, a)
        if twist:
            a = free * twist / Lf * ds
            B = rot(B, T, a); N = rot(N, T, a)
        if current is not None and cur_strength and s > cur_start:
            C = np.asarray(current, float)
            ax = np.cross(T, C); m = np.linalg.norm(ax)
            if m > 1e-9:
                w = smoothstep(cur_start, cur_start + 0.15 * L, s)
                a = cur_strength * w * m * ds / L
                ax /= m
                T = rot(T, ax, a); B = rot(B, ax, a); N = rot(N, ax, a)
        if zmin is not None and P[2] < zmin + 0.004 and T[2] < 0:
            th = np.array([T[0], T[1], 0.0]); th = unit(th)
            ax = np.cross(T, th); m = np.linalg.norm(ax)
            if m > 1e-9:
                ax /= m; a = np.arcsin(min(m, 1.0))
                T = rot(T, ax, a); B = rot(B, ax, a); N = rot(N, ax, a)
        T = unit(T); B = unit(B - T * np.dot(B, T)); N = np.cross(T, B)
        P = P + T * ds
        Ps.append(P.copy()); Ts.append(T); Bs.append(B); Ns.append(N)
    return Spine(np.array(Ps), np.array(Ts), np.array(Bs), np.array(Ns), L)


def path_spine(points, up=(0, 0, 1), n=200):
    """Spine through a polyline (resampled by arclength, parallel-transport frames)."""
    pts = np.asarray(points, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)]); L = cum[-1]
    sv = np.linspace(0, L, n)
    P = np.stack([np.interp(sv, cum, pts[:, k]) for k in range(3)], -1)
    # smooth slightly
    for _ in range(2):
        P[1:-1] = 0.25 * P[:-2] + 0.5 * P[1:-1] + 0.25 * P[2:]
    T = unit(np.gradient(P, axis=0))
    B = np.zeros_like(T); N = np.zeros_like(T)
    b = np.cross(up, T[0])
    if np.linalg.norm(b) < 1e-6:
        b = np.cross((1, 0, 0), T[0])
    b = unit(b)
    for i in range(n):
        b = unit(b - T[i] * np.dot(b, T[i]))
        B[i] = b; N[i] = np.cross(T[i], b)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    return Spine(P, T, B, N, float(seg.sum()))


# ----------------------------------------------------------------- leaf blade

def build_blade(spine, Lmax, hw, thick, Nu, Nv, lend=None, curl=None, ridge=None,
                uv_rect=(0, 0, 1, 1), elem=-1, s_offset=0.0, flex_start=0.0,
                v_from=0.0, disp=None):
    """Flat (thickened) blade swept along spine from s_offset to s_offset+Lmax.
    hw(t), thick(t): half-width / thickness as functions of t in [0,1].
    lend(u): tip outline, fraction of length reached at across-coordinate u.
    curl(u,t): offset along blade normal (inrolling / V-shape), in metres.
    ridge(u): extra thickness profile for veins / midrib, in metres.
    disp(u,t): extra displacement along normal of the top face (metres)."""
    u = np.linspace(-1, 1, Nu)
    x = np.linspace(0, 1, Nv)
    vp = 0.55 * x + 0.45 * (0.5 - 0.5 * np.cos(np.pi * x))     # denser at base & tip
    vp = v_from + (1 - v_from) * vp
    U, VP = np.meshgrid(u, vp)                                    # (Nv, Nu)
    LE = lend(U) if lend else np.ones_like(U)
    t = VP * LE
    s = s_offset + t * Lmax
    P, T, B, N = spine.at(s.ravel())
    P = P.reshape(Nv, Nu, 3); B = B.reshape(Nv, Nu, 3); N = N.reshape(Nv, Nu, 3)
    w = hw(t)
    th = thick(t) * (0.22 + 0.78 * np.sqrt(np.clip(1 - U ** 2, 0, 1)))
    if ridge is not None:
        th = th + ridge(U) * np.clip(1 - 1.5 * np.maximum(t - 0.8, 0), 0, 1)
    c = curl(U, t) if curl else 0.0
    d = disp(U, t) if disp else 0.0
    mid = P + B * (U * w)[..., None] + N * np.asarray(c)[..., None] if np.ndim(c) else P + B * (U * w)[..., None]
    top = mid + N * (th / 2 + d)[..., None]
    bot = mid - N * (th / 2)[..., None]
    R = 2 * Nu
    ring = np.concatenate([top, bot[:, ::-1]], axis=1)            # (Nv, R, 3)
    nrm = np.concatenate([N, -N[:, ::-1]], axis=1)
    V = ring.reshape(-1, 3); Nn = nrm.reshape(-1, 3)
    u0, v0, u1, v1 = uv_rect
    uvt = np.stack([u0 + (U + 1) / 2 * (u1 - u0), v0 + t * (v1 - v0)], -1)
    uvr = np.concatenate([uvt, uvt[:, ::-1]], axis=1).reshape(-1, 2)

    def vid(j, r):
        return j * R + (r % R)
    F = []
    for j in range(Nv - 1):
        for r in range(R):
            F.append((vid(j, r), vid(j, r + 1), vid(j + 1, r + 1), vid(j + 1, r)))
    jb, jt = 0, Nv - 1
    for i in range(Nu - 1):
        ti, ti1, bi, bi1 = i, i + 1, R - 1 - i, R - 2 - i
        F.append((vid(jb, bi), vid(jb, bi1), vid(jb, ti1), vid(jb, ti)))
        F.append((vid(jt, ti), vid(jt, ti1), vid(jt, bi1), vid(jt, bi)))
    F = np.array(F)
    if _signed_volume(V, F) < 0:
        F = F[:, ::-1]
    UV = [tuple(map(tuple, uvr[f])) for f in F]
    sv = np.concatenate([s, s[:, ::-1]], axis=1).ravel()
    tv = np.concatenate([t, t[:, ::-1]], axis=1).ravel()
    flex = smoothstep(flex_start, 1.0, tv)
    p = Part()
    p.add(V, Nn, [tuple(f) for f in F], UV, 0, elem, sv, flex)
    return p


def _signed_volume(V, F):
    F = np.asarray(F)
    a = V[F[:, 0]]
    vol = 0.0
    for k in range(1, F.shape[1] - 1):
        vol += np.sum(a * np.cross(V[F[:, k]], V[F[:, k + 1]]))
    return vol


# ----------------------------------------------------------------- tubes

def build_tube(spine, radius, Nr, Ns, uv_u=(0, 1), v_tile=0.01, s0=0.0, s1=None,
               ratio=1.0, cap0='flat', cap1='round', elem=-1, flex_from=None,
               bump=None, ring_twist=0.0):
    """Closed tube along spine.  radius(t) in metres, ratio = ry/rx (flattening).
    cap: 'flat' (fan), 'round' (hemispherical rings then fan)."""
    s1 = spine.L if s1 is None else s1
    tt = np.linspace(0, 1, Ns)
    s = s0 + tt * (s1 - s0)
    P, T, B, N = spine.at(s)
    r = np.array([radius(x) for x in tt]) if callable(radius) else np.full(Ns, radius)
    ang = np.linspace(0, 2 * np.pi, Nr, endpoint=False)
    rings, nrms, ss, us = [], [], [], []
    dirs = np.cos(ang)[None, :, None] * B[:, None] + np.sin(ang)[None, :, None] * N[:, None] * ratio
    nd = unit(np.cos(ang)[None, :, None] * B[:, None] + np.sin(ang)[None, :, None] * N[:, None] / max(ratio, 1e-3))
    rr = r[:, None]
    if bump is not None:
        rr = rr * (1 + bump(s[:, None], ang[None, :]))
    ringP = P[:, None] + dirs * rr[..., None]
    ringP = list(ringP); ringN = list(nd); svals = list(s)
    def cap_rings(end):
        idx = 0 if end == 0 else -1
        sign = -1 if end == 0 else 1
        out = []
        for k in (1, 2, 3):
            f = k / 4.0
            rad = r[idx] * np.cos(f * np.pi / 2)
            off = r[idx] * np.sin(f * np.pi / 2) * 0.9
            c = P[idx] + sign * T[idx] * off
            out.append((c[None] + dirs[idx] * rad, unit(dirs[idx] * np.cos(f * 1.57) / max(rad, 1e-9) * rad + sign * T[idx] * np.sin(f * 1.57)), s[idx]))
        return out
    if cap0 == 'round':
        for (rp, rn, sc) in reversed(cap_rings(0)):
            ringP.insert(0, rp); ringN.insert(0, rn); svals.insert(0, sc)
    if cap1 == 'round':
        for (rp, rn, sc) in cap_rings(1):
            ringP.append(rp); ringN.append(rn); svals.append(sc)
    M = len(ringP)
    V = np.concatenate(ringP); Nn = np.concatenate(ringN)
    sv = np.repeat(np.array(svals), Nr)
    # end centres
    c0 = ringP[0].mean(0); c1 = ringP[-1].mean(0)
    if cap0 == 'round':
        c0 = P[0] - T[0] * r[0] * 0.9
    if cap1 == 'round':
        c1 = P[-1] + T[-1] * r[-1] * 0.9
    i0 = len(V); i1 = len(V) + 1
    V = np.vstack([V, c0, c1]); Nn = np.vstack([Nn, -T[0], T[-1]])
    sv = np.concatenate([sv, [svals[0], svals[-1]]])
    ua, ub = uv_u
    F, UV = [], []
    vcoord = np.array(svals) / v_tile
    for j in range(M - 1):
        for k in range(Nr):
            k1 = (k + 1) % Nr
            F.append((j * Nr + k, j * Nr + k1, (j + 1) * Nr + k1, (j + 1) * Nr + k))
            uk = ua + (ub - ua) * k / Nr; uk1 = ua + (ub - ua) * (k + 1) / Nr
            UV.append(((uk, vcoord[j]), (uk1, vcoord[j]), (uk1, vcoord[j + 1]), (uk, vcoord[j + 1])))
    for k in range(Nr):
        k1 = (k + 1) % Nr
        uk = ua + (ub - ua) * k / Nr; uk1 = ua + (ub - ua) * (k + 1) / Nr
        um = 0.5 * (uk + uk1)
        F.append((i0, k1, k)); UV.append(((um, vcoord[0]), (uk1, vcoord[0]), (uk, vcoord[0])))
        F.append(((M - 1) * Nr + k, (M - 1) * Nr + k1, i1)); UV.append(((uk, vcoord[-1]), (uk1, vcoord[-1]), (um, vcoord[-1])))
    vol = 0.0
    for f in F:
        a = V[f[0]]
        for q in range(1, len(f) - 1):
            vol += np.dot(a, np.cross(V[f[q]], V[f[q + 1]]))
    if vol < 0:
        F = [tuple(reversed(f)) for f in F]; UV = [tuple(reversed(x)) for x in UV]
    if flex_from is None:
        flex = np.zeros(len(V))
    else:
        flex = smoothstep(flex_from, spine.L, sv)
    p = Part()
    p.add(V, Nn, F, UV, 0, elem, sv, flex)
    return p


def line_spine(p0, d, L, B, n=60):
    d = unit(np.asarray(d, float)); B = unit(np.asarray(B, float) - d * np.dot(B, d))
    N = np.cross(d, B)
    sv = np.linspace(0, L, n)
    P = np.asarray(p0, float)[None] + sv[:, None] * d[None]
    return Spine(P, np.tile(d, (n, 1)), np.tile(B, (n, 1)), np.tile(N, (n, 1)), L)
