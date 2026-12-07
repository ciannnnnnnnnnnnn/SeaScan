// src/components/PhotoCropper.jsx
// Lets the user draw a box around the leaves before identification. The model
// shrinks every photo to 320 x 320, so in a wide shot a small plant is only a
// few pixels across; cropping to the leaves keeps their detail.
// Drag inside the box to move it, drag a corner to resize it, or drag anywhere
// else to draw a new box. Arrow keys move it; Shift + arrows resize it.
import React, { useEffect, useRef, useState } from 'react';
import { Crop, X, RotateCcw } from 'lucide-react';

const MIN_FRAC = 0.06;   // smallest box, as a fraction of the photo side
const MIN_PIXELS = 64;   // smallest crop in real photo pixels
const INITIAL = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
const CORNERS = ['nw', 'ne', 'sw', 'se'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Keep a box inside the photo and at least MIN_FRAC on each side. */
function fit({ x, y, w, h }) {
  w = clamp(w, MIN_FRAC, 1);
  h = clamp(h, MIN_FRAC, 1);
  return { x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), w, h };
}

/** Box from two corner points (fractions). */
function boxFromPoints(ax, ay, bx, by) {
  return fit({ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) });
}

export default function PhotoCropper({ src, onCancel, onCrop }) {
  const frameRef = useRef(null);
  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const [box, setBox] = useState(INITIAL);
  const [natural, setNatural] = useState(null); // { w, h } of the photo
  const [error, setError] = useState(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  useEffect(() => { boxRef.current?.focus(); }, [natural]);

  const pointAt = (e) => {
    const r = frameRef.current.getBoundingClientRect();
    return { px: clamp((e.clientX - r.left) / r.width, 0, 1), py: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const { px, py } = pointAt(e);
    const corner = e.target.dataset?.corner;
    const inside = px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
    if (corner) {
      // The opposite corner stays fixed while this one follows the pointer.
      const fx = corner.includes('w') ? box.x + box.w : box.x;
      const fy = corner.includes('n') ? box.y + box.h : box.y;
      dragRef.current = { mode: 'resize', fx, fy };
    } else if (inside) {
      dragRef.current = { mode: 'move', dx: px - box.x, dy: py - box.y };
    } else {
      dragRef.current = { mode: 'draw', fx: px, fy: py };
      setBox(boxFromPoints(px, py, px + MIN_FRAC, py + MIN_FRAC));
    }
    frameRef.current.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const { px, py } = pointAt(e);
    if (d.mode === 'move') setBox((b) => fit({ ...b, x: px - d.dx, y: py - d.dy }));
    else setBox(boxFromPoints(d.fx, d.fy, px, py));
  };

  const onPointerUp = (e) => {
    dragRef.current = null;
    if (frameRef.current?.hasPointerCapture(e.pointerId)) frameRef.current.releasePointerCapture(e.pointerId);
  };

  const onBoxKey = (e) => {
    const step = 0.02;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    setBox((b) => (e.shiftKey
      ? fit({ ...b, w: b.w + m[0], h: b.h + m[1] })
      : fit({ ...b, x: b.x + m[0], y: b.y + m[1] })));
  };

  const apply = async () => {
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const sx = Math.round(box.x * img.naturalWidth);
      const sy = Math.round(box.y * img.naturalHeight);
      const sw = Math.round(box.w * img.naturalWidth);
      const sh = Math.round(box.h * img.naturalHeight);
      if (sw < MIN_PIXELS || sh < MIN_PIXELS) {
        setError('That area is too small to identify. Draw a larger box around the leaves.');
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      canvas.toBlob((blob) => {
        if (!blob) { setError('Could not crop the photo. Please try again.'); return; }
        onCrop(new File([blob], `cropped-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.92);
    } catch {
      setError('Could not crop the photo. Please try again.');
    }
  };

  const pct = (v) => `${v * 100}%`;
  const aspect = natural ? natural.w / natural.h : 1;

  return (
    <div className="backdrop-in fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="crop-title"
        className="modal-in w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 id="crop-title" className="text-sm font-semibold text-white flex items-center gap-2">
            <Crop className="w-4 h-4 text-teal-400" /> Crop to the leaves
          </h2>
          <button type="button" onClick={onCancel} aria-label="Close without cropping"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-black flex items-center justify-center p-3">
          {/* Frame exactly the size of the shown photo, so fractions map to the photo.
              Width fits the dialog; height = width / aspect, so it never exceeds 60vh. */}
          <div
            ref={frameRef}
            className="relative overflow-hidden select-none touch-none cursor-crosshair"
            style={{ aspectRatio: aspect, width: `min(100%, calc(60vh * ${aspect}))` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <img
              src={src}
              alt="Photo to crop"
              draggable={false}
              onLoad={(e) => setNatural({ w: e.target.naturalWidth, h: e.target.naturalHeight })}
              className="block w-full h-full pointer-events-none"
            />
            <div
              ref={boxRef}
              tabIndex={0}
              role="group"
              aria-label="Crop area. Arrow keys move it; Shift and arrow keys resize it."
              onKeyDown={onBoxKey}
              className="absolute border-2 border-teal-300 cursor-move focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h), boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.6)' }}
            >
              {CORNERS.map((c) => (
                <span
                  key={c}
                  data-corner={c}
                  className={`absolute w-5 h-5 -m-2.5 rounded-sm bg-teal-300 border-2 border-slate-950 ${c.includes('n') ? 'top-0' : 'bottom-0'} ${c.includes('w') ? 'left-0' : 'right-0'} ${c === 'nw' || c === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-400 leading-relaxed">
            Draw a box around the leaves you want identified, leaving out sand, water and other plants.
            Include the leaf tips — they are often what separates look-alike species.
          </p>
          {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => { setBox(INITIAL); setError(null); }}
              className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold flex items-center gap-2">
              <RotateCcw className="w-4 h-4" /> Reset
            </button>
            <button type="button" onClick={onCancel}
              className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold">
              Cancel
            </button>
            <button type="button" onClick={apply} disabled={!natural}
              className="flex-1 py-3 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-slate-950 font-bold text-sm flex items-center justify-center gap-2">
              <Crop className="w-4 h-4" /> Identify this area
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
