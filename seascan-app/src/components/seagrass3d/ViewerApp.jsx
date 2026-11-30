// src/components/seagrass3d/ViewerApp.jsx
// The 3D seagrass viewer itself (three.js via @react-three/fiber). Loaded lazily
// by SeagrassViewer.jsx, so pages without a viewer never download three.js.
//
// Progressive detail: LOD2 (preview) shows first, LOD1 (standard) loads next,
// LOD0 (HD) only on the "HD detail" button or, on desktops, when the user zooms
// in close. Phones / low-memory / data-saver devices never load HD on their own.
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import {
  AnimationMixer, CanvasTexture, Color, FogExp2, LoopRepeat, PMREMGenerator, Spherical, Vector3,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Play, Pause, RotateCcw, Grid3x3, Tag, Maximize2, Minimize2, Sparkles, SlidersHorizontal, RefreshCw,
} from 'lucide-react';
import { canAutoLoadHD, modelUrl } from '../../lib/seagrassModels';
import { disposeObject, loadGLB, loadHotspots, loadManifest } from './modelLoader';

const WATER = '#0b3a46';
const SAND = '#b8a682';
const HEIGHT = 'clamp(340px, 62vh, 560px)';
const MORPHS = [
  ['current_sway_left', 'Current (left)'],
  ['current_sway_right', 'Current (right)'],
  ['wave_surge', 'Wave surge'],
  ['low_tide_flattened', 'Low tide (flattened)'],
  ['wilted', 'Wilted'],
];
const NO_MORPHS = Object.fromEntries(MORPHS.map(([k]) => [k, 0]));
const LOD_LABEL = { 2: 'preview', 1: 'standard', 0: 'HD' };
const CLIP = 'current_sway_loop';
const mb = (b) => `${(b / 1e6).toFixed(1)} MB`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------- loading
/**
 * Loads LOD2 -> LOD1 (-> LOD0 when wantHD) one after another and shows the best
 * one loaded so far. A replaced level is disposed (GPU memory freed); everything
 * is disposed on unmount. The viewer is remounted (keyed) for another species.
 */
function useModels(speciesKey, wantHD, onFatal) {
  const [current, setCurrent] = useState(null);     // { lod, gltf }
  const [frame, setFrame] = useState(null);         // plant bounds, from the first level (kept across levels)
  const [progress, setProgress] = useState(null);   // { lod, loaded, total }
  const [note, setNote] = useState(null);
  const [step, setStep] = useState(0);
  const loaded = useRef(new Map());                 // lod -> gltf still in memory
  const tried = useRef(new Set());                  // lods loaded or failed
  const busy = useRef(false);
  const abort = useRef(null);
  const fatal = useRef(onFatal);
  useEffect(() => { fatal.current = onFatal; }, [onFatal]);

  // One download at a time; a download is only cancelled when the viewer closes
  // (pressing "HD detail" mid-way just queues HD after the current one).
  useEffect(() => {
    if (busy.current) return;
    const done = tried.current;
    const next = !done.has(2) ? 2 : !done.has(1) ? 1 : wantHD && !done.has(0) ? 0 : null;
    if (next === null) return;
    busy.current = true;
    const ac = new AbortController();
    abort.current = ac;
    (async () => {
      const manifest = await loadManifest();
      const expected = manifest?.[speciesKey]?.lods?.[next] || 0;
      const version = manifest?.version ? `?v=${manifest.version}` : '';
      setProgress({ lod: next, loaded: 0, total: expected });
      const gltf = await loadGLB(modelUrl(speciesKey, next) + version, {
        signal: ac.signal,
        expectedBytes: expected,
        onProgress: (l, t) => setProgress({ lod: next, loaded: l, total: t }),
      });
      done.add(next);
      loaded.current.set(next, gltf);
      busy.current = false;
      setProgress(null);
      setFrame((f) => f ?? gltf.scene.userData.frame);
      setCurrent((prev) => (prev && prev.lod < next ? prev : { lod: next, gltf }));
      setStep((n) => n + 1);
    })().catch((err) => {
      busy.current = false;
      if (err?.name === 'AbortError') return;
      console.error('[SeaScan 3D]', err);
      done.add(next);
      setProgress(null);
      if (next === 2) fatal.current?.('The 3D model could not be loaded. Check your internet connection.');
      else setNote(next === 0 ? 'The HD model could not be loaded.' : 'The standard model could not be loaded, so the preview is shown.');
      setStep((n) => n + 1);
    });
  }, [speciesKey, wantHD, step]);

  // Free the level that was just replaced (after it has left the screen).
  useEffect(() => {
    if (!current) return undefined;
    const id = setTimeout(() => {
      for (const [lod, g] of loaded.current) {
        if (lod !== current.lod) { disposeObject(g.scene); loaded.current.delete(lod); }
      }
    }, 400);
    return () => clearTimeout(id);
  }, [current]);

  useEffect(() => {
    const map = loaded.current;
    const done = tried.current;
    return () => {
      abort.current?.abort();
      for (const g of map.values()) disposeObject(g.scene);
      map.clear();
      // React StrictMode (dev) mounts twice: let the second mount start over
      done.clear();
      busy.current = false;
      setStep((n) => n + 1);
    };
  }, []);

  return { current, frame, progress, note };
}

// ---------------------------------------------------------------------------- scene parts
/** Blue-green water: background, fog scaled to the plant, a neutral environment map. */
function Water({ frame }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.55;
    scene.background = new Color(WATER);
    scene.fog = new FogExp2(WATER, 0.14 / frame.radius);
    invalidate();
    return () => {
      scene.environment = null;
      scene.background = null;
      scene.fog = null;
      env.dispose();
    };
  }, [gl, scene, frame, invalidate]);
  return null;
}

/** Soft sky/sand fill plus a "sun" from above with soft shadows sized to the plant. */
function Lights({ frame }) {
  const sun = useRef(null);
  const { center: c, radius: r } = frame;
  useEffect(() => {
    const l = sun.current;
    if (!l) return;
    l.target.position.copy(c);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -r * 1.3; cam.right = r * 1.3; cam.top = r * 1.3; cam.bottom = -r * 1.3;
    cam.near = r * 0.05; cam.far = r * 8;
    cam.updateProjectionMatrix();
  }, [c, r]);
  return (
    <>
      <hemisphereLight args={['#c4eef2', '#8a7752', 0.8]} />
      <directionalLight
        ref={sun}
        position={[c.x + r * 1.1, c.y + r * 3, c.z + r * 1.5]}
        intensity={2.4}
        color="#f1fff8"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={r * 0.003}
        shadow-radius={4}
      />
    </>
  );
}

/** Sand-coloured disc at the plant's lowest point, fading out at the edge. */
function Ground({ frame }) {
  const fade = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, '#fff');
    grd.addColorStop(0.55, '#fff');
    grd.addColorStop(1, '#000');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new CanvasTexture(cv);
  }, []);
  useEffect(() => () => fade.dispose(), [fade]);
  const { center: c, radius: r, minY } = frame;
  return (
    <mesh rotation-x={-Math.PI / 2} position={[c.x, minY - r * 0.003, c.z]} receiveShadow>
      <circleGeometry args={[r * 2.6, 64]} />
      <meshStandardMaterial color={SAND} roughness={1} alphaMap={fade} transparent />
    </mesh>
  );
}

function HotspotMarker({ h, open, onToggle }) {
  // Open the label towards the side of the viewer that has room.
  const [place, setPlace] = useState('left-6 top-1/2 -translate-y-1/2');
  const toggle = (e) => {
    e.stopPropagation();
    const box = e.currentTarget.closest('[data-viewer]')?.getBoundingClientRect();
    const r = e.currentTarget.getBoundingClientRect();
    if (box) {
      const fx = (r.left - box.left) / box.width;
      const fy = (r.top - box.top) / box.height;
      const x = fx > 0.6 ? 'right-6' : 'left-6';
      const y = fy < 0.3 ? 'top-0' : fy > 0.7 ? 'bottom-0' : 'top-1/2 -translate-y-1/2';
      setPlace(`${x} ${y}`);
    }
    onToggle();
  };
  return (
    <div className="relative" onPointerDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={toggle}
        aria-label={open ? `Hide: ${h.label}` : `Show: ${h.label}`}
        aria-expanded={open}
        className="block w-4 h-4 rounded-full bg-teal-300 border-2 border-slate-950 shadow-[0_0_0_4px_rgba(94,234,212,0.35)] hover:scale-125 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      />
      {open && (
        <div className={`absolute ${place} w-56 max-w-[55vw] rounded-xl bg-slate-950/95 border border-slate-700 p-3 text-left shadow-xl`}>
          <p className="text-xs font-bold text-teal-300">{h.label}</p>
          <p className="text-xs text-slate-300 leading-snug mt-1">{h.text}</p>
        </div>
      )}
    </div>
  );
}

/** Markers on ID features. Each rides on the nearest bone, so it follows the sway. */
function Hotspots({ gltf, hotspots, active, setActive }) {
  const anchors = useMemo(() => {
    const bones = gltf.scene.userData.restBones || [];
    return hotspots
      .filter((h) => Array.isArray(h.position) && h.position.length === 3)
      .map((h) => {
        const p = new Vector3().fromArray(h.position);
        let best = null;
        let bd = Infinity;
        for (const b of bones) {
          const d = b.pos.distanceToSquared(p);
          if (d < bd) { bd = d; best = b; }
        }
        return { h, parent: best ? best.bone : gltf.scene, local: best ? p.clone().applyMatrix4(best.inv) : p };
      });
  }, [gltf, hotspots]);
  return anchors.map(({ h, parent, local }) => (
    <Fragment key={h.id}>
      {createPortal(
        <Html position={local} center zIndexRange={[30, 10]}>
          <HotspotMarker h={h} open={active === h.id} onToggle={() => setActive(active === h.id ? null : h.id)} />
        </Html>,
        parent,
      )}
    </Fragment>
  ));
}

/** The plant, its animation, poses, framing, camera helpers and camera sync. */
function Plant({
  model, frame, playing, morphs, wireframe, hotspots, showHotspots, active, setActive,
  timeRef, apiRef, sync, onZoomIn, speciesKey, visible,
}) {
  const { camera, invalidate } = useThree();
  const controls = useThree((s) => s.controls);
  const { gltf } = model;
  const homeDist = useRef(1);
  const tween = useRef(null);
  const applyingSync = useRef(false);
  const lastClick = useRef(0);
  const zoomIn = useRef(onZoomIn);
  useEffect(() => { zoomIn.current = onZoomIn; }, [onZoomIn]);

  // --- sway animation (time is kept across LOD swaps)
  const mixer = useMemo(() => new AnimationMixer(gltf.scene), [gltf]);
  useEffect(() => {
    const clip = gltf.animations.find((a) => a.name === CLIP) ?? gltf.animations[0];
    if (clip) {
      mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();
      mixer.setTime(timeRef.current);
    }
    invalidate();
    return () => { mixer.stopAllAction(); mixer.uncacheRoot(gltf.scene); };
  }, [gltf, mixer, timeRef, invalidate]);

  // --- poses (morph targets) and wireframe
  useEffect(() => {
    gltf.scene.traverse((o) => {
      if (!o.morphTargetDictionary || !o.morphTargetInfluences) return;
      for (const [name, v] of Object.entries(morphs)) {
        const i = o.morphTargetDictionary[name];
        if (i !== undefined) o.morphTargetInfluences[i] = v;
      }
    });
    invalidate();
  }, [gltf, morphs, invalidate]);
  useEffect(() => {
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.wireframe = wireframe;
    });
    invalidate();
  }, [gltf, wireframe, invalidate]);
  useEffect(() => { if (visible) invalidate(); }, [visible, invalidate]);

  // --- camera
  const reset = useCallback(() => {
    if (!controls) return;
    const { center, radius } = frame;
    const vfov = (camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * 1.0; // whole plant + a margin for labels
    homeDist.current = dist;
    camera.near = radius * 0.002;   // close-ups of a leaf tip must not clip
    camera.far = radius * 60;
    camera.updateProjectionMatrix();
    tween.current = null;
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(new Vector3(0.45, 0.32, 1).normalize(), dist);
    controls.minDistance = radius * 0.012;
    controls.maxDistance = dist * 3;
    controls.update();
    invalidate();
  }, [camera, controls, frame, invalidate]);
  useEffect(() => { reset(); }, [reset]);

  const viewState = useCallback(() => {
    const s = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    return { theta: s.theta, phi: s.phi, zoom: s.radius / homeDist.current };
  }, [camera, controls]);

  const focusOn = useCallback((p) => {
    if (!controls) return;
    const off = camera.position.clone().sub(controls.target);
    const len = Math.max(controls.minDistance * 3, off.length() * 0.4);
    tween.current = {
      t: 0,
      fromT: controls.target.clone(),
      toT: p.clone(),
      fromP: camera.position.clone(),
      toP: p.clone().add(off.setLength(len)),
    };
    invalidate();
  }, [camera, controls, invalidate]);

  // keyboard / button helpers
  useEffect(() => {
    if (!controls) return undefined;
    const move = (fn) => {
      tween.current = null;
      const off = camera.position.clone().sub(controls.target);
      fn(off);
      camera.position.copy(controls.target).add(off);
      controls.update();
      invalidate();
    };
    apiRef.current = {
      reset,
      rotate: (dTheta, dPhi) => move((off) => {
        const s = new Spherical().setFromVector3(off);
        s.theta += dTheta;
        s.phi = clamp(s.phi + dPhi, 0.05, Math.PI - 0.05);
        off.setFromSpherical(s);
      }),
      zoom: (f) => move((off) => off.setLength(clamp(off.length() * f, controls.minDistance, controls.maxDistance))),
    };
    return () => { apiRef.current = null; };
  }, [apiRef, camera, controls, invalidate, reset]);

  // zoom-in detection (auto HD) and camera sync
  useEffect(() => {
    if (!controls) return undefined;
    const listener = (v) => {
      applyingSync.current = true;
      tween.current = null;
      const s = new Spherical(v.zoom * homeDist.current, v.phi, v.theta);
      camera.position.copy(controls.target).add(new Vector3().setFromSpherical(s));
      controls.update();
      applyingSync.current = false;
      invalidate();
    };
    const onChange = () => {
      if (camera.position.distanceTo(controls.target) < homeDist.current * 0.35) zoomIn.current?.();
      if (sync && !applyingSync.current) sync.publish(listener, viewState());
    };
    controls.addEventListener('change', onChange);
    const unsubscribe = sync ? sync.subscribe(listener) : null;
    return () => {
      controls.removeEventListener('change', onChange);
      unsubscribe?.();
    };
  }, [camera, controls, sync, viewState, invalidate]);

  useFrame((_, dt) => {
    if (playing) {
      mixer.update(Math.min(dt, 0.1));
      timeRef.current = mixer.time;
    }
    const tw = tween.current;
    if (tw && controls) {
      tw.t = Math.min(1, tw.t + dt / 0.6);
      const k = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - ((-2 * tw.t + 2) ** 2) / 2;
      controls.target.lerpVectors(tw.fromT, tw.toT, k);
      camera.position.lerpVectors(tw.fromP, tw.toP, k);
      controls.update();
      if (tw.t >= 1) tween.current = null;
      invalidate();
    }
  });

  // click: dev position log; double click / double tap: focus on that point
  const onClick = (e) => {
    if (e.delta > 6) return; // that was a drag
    e.stopPropagation();
    const now = performance.now();
    if (now - lastClick.current < 350) {
      lastClick.current = 0;
      focusOn(e.point);
      return;
    }
    lastClick.current = now;
    setActive(null);
    if (import.meta.env.DEV) {
      const p = e.point.toArray().map((v) => Math.round(v * 1e5) / 1e5);
      const posed = playing || Object.values(morphs).some((v) => v > 0);
      console.info(
        `[SeaScan 3D] ${speciesKey}: clicked at ${JSON.stringify(p)}`
        + ' (paste as "position" in public/models/seagrass/hotspots.json)'
        + (posed ? '. Pause the sway and reset the poses first for the exact rest position.' : ''),
      );
    }
  };

  return (
    <>
      <primitive object={gltf.scene} onClick={onClick} />
      {showHotspots && !Object.values(morphs).some((v) => v > 0) && <Hotspots gltf={gltf} hotspots={hotspots} active={active} setActive={setActive} />}
    </>
  );
}

// ---------------------------------------------------------------------------- UI
function PanelButton({ icon: Icon, label, onClick, pressed, expanded, disabled, compact, spin }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-label={compact ? label : undefined}
      title={label}
      className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:opacity-50 disabled:cursor-not-allowed ${
        pressed ? 'bg-teal-500/15 border-teal-500/40 text-teal-300' : 'bg-slate-800 hover:bg-slate-700 border-transparent text-slate-200'
      }`}
    >
      <Icon className={`w-3.5 h-3.5 shrink-0 ${spin ? 'animate-spin' : ''}`} aria-hidden="true" />
      {!compact && <span>{label}</span>}
    </button>
  );
}

export default function ViewerApp({ speciesKey, name, visible, onFatal, sync = null, compact = false }) {
  const rootRef = useRef(null);
  const apiRef = useRef(null);
  const timeRef = useRef(0);
  const reduceMotion = useMemo(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);
  const autoHD = useMemo(() => canAutoLoadHD(), []);
  const [playing, setPlaying] = useState(!reduceMotion);
  const [morphs, setMorphs] = useState(NO_MORPHS);
  const [wireframe, setWireframe] = useState(false);
  const [showHotspots, setShowHotspots] = useState(true);
  const [active, setActive] = useState(null);
  const [showPoses, setShowPoses] = useState(false);
  const [wantHD, setWantHD] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [hotspots, setHotspots] = useState([]);
  const [manifest, setManifest] = useState(null);
  const { current, frame, progress, note } = useModels(speciesKey, wantHD, onFatal);

  useEffect(() => {
    let on = true;
    loadHotspots().then((all) => { if (on) setHotspots(Array.isArray(all?.[speciesKey]) ? all[speciesKey] : []); });
    loadManifest().then((m) => { if (on) setManifest(m); });
    return () => { on = false; };
  }, [speciesKey]);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const canFullscreen = !!document.fullscreenEnabled;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  };

  const onZoomIn = useCallback(() => { if (autoHD) setWantHD(true); }, [autoHD]);

  const onKeyDown = (e) => {
    const api = apiRef.current;
    if (!api) return;
    const step = e.shiftKey ? 0.4 : 0.15;
    const actions = {
      ArrowLeft: () => api.rotate(-step, 0),
      ArrowRight: () => api.rotate(step, 0),
      ArrowUp: () => api.rotate(0, -step),
      ArrowDown: () => api.rotate(0, step),
      '+': () => api.zoom(0.8),
      '=': () => api.zoom(0.8),
      '-': () => api.zoom(1.25),
      _: () => api.zoom(1.25),
      r: () => api.reset(),
      R: () => api.reset(),
      Home: () => api.reset(),
      Escape: () => setActive(null),
    };
    const fn = actions[e.key];
    if (fn) { e.preventDefault(); fn(); }
  };

  const hdBytes = manifest?.[speciesKey]?.lods?.[0];
  const hdLoading = progress?.lod === 0;
  const pct = progress && progress.total ? Math.round((100 * progress.loaded) / progress.total) : null;
  const frameloop = !visible ? 'never' : playing ? 'always' : 'demand';
  const posed = Object.values(morphs).some((v) => v > 0);

  return (
    <div ref={rootRef} className={fullscreen ? 'h-full flex flex-col bg-slate-950 p-3 gap-3' : 'space-y-3'}>
      <div
        data-theme="dark"
        data-viewer=""
        className={`relative rounded-2xl overflow-hidden border border-slate-800 focus-within:border-teal-500/60 ${fullscreen ? 'flex-1 min-h-0' : ''}`}
        style={fullscreen ? { background: WATER } : { height: HEIGHT, background: WATER }}
      >
        <div
          tabIndex={0}
          role="application"
          aria-label={`3D model of ${name}. Arrow keys rotate, plus and minus zoom, R resets the view.`}
          onKeyDown={onKeyDown}
          className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-400 rounded-2xl"
          style={{ touchAction: 'none' }}
        >
          <Canvas
            shadows="percentage" // PCF: soft-filtered in current three.js (PCFSoftShadowMap is deprecated)
            dpr={[1, 2]}
            frameloop={frameloop}
            camera={{ fov: 35, near: 0.001, far: 50, position: [0.3, 0.2, 0.4] }}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              gl.domElement.addEventListener('webglcontextlost', (ev) => {
                ev.preventDefault();
                onFatal?.('The 3D view stopped because the graphics memory was reset.');
              });
            }}
            onPointerMissed={() => setActive(null)}
          >
            {current && frame && (
              <>
                <Water frame={frame} />
                <Lights frame={frame} />
                <Ground frame={frame} />
                <Plant
                  model={current}
                  frame={frame}
                  playing={playing}
                  morphs={morphs}
                  wireframe={wireframe}
                  hotspots={hotspots}
                  showHotspots={showHotspots}
                  active={active}
                  setActive={setActive}
                  timeRef={timeRef}
                  apiRef={apiRef}
                  sync={sync}
                  onZoomIn={onZoomIn}
                  speciesKey={speciesKey}
                  visible={visible}
                />
              </>
            )}
            <OrbitControls makeDefault enableDamping dampingFactor={0.12} zoomToCursor />
          </Canvas>
        </div>

        {!current && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-300 text-sm pointer-events-none" role="status">
            <span className="flex items-center gap-2 px-4 text-center">
              <RefreshCw className="w-4 h-4 animate-spin text-teal-300 shrink-0" aria-hidden="true" />
              <span>Loading 3D model of <em>{name}</em>{pct !== null ? ` (${pct}%)` : '…'}</span>
            </span>
            <div className="w-48 h-1.5 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-label="Download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
              <div className="h-full bg-teal-400 transition-[width]" style={{ width: `${pct ?? 5}%` }} />
            </div>
          </div>
        )}

        {current && (
          <div className="absolute top-2 left-2 pointer-events-none rounded-lg bg-slate-950/75 border border-slate-700/70 px-2 py-1 text-[11px] text-slate-300 flex items-center gap-1.5" role="status" aria-live="polite">
            {progress ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin text-teal-300" aria-hidden="true" />
                Loading {LOD_LABEL[progress.lod]} detail{pct !== null ? ` ${pct}%` : '…'}
              </>
            ) : (
              <>Detail: {LOD_LABEL[current.lod]}</>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="3D viewer controls" role="toolbar">
        <PanelButton icon={playing ? Pause : Play} label={playing ? 'Pause sway' : 'Play sway'} onClick={() => setPlaying((p) => !p)} compact={compact} />
        <PanelButton icon={SlidersHorizontal} label="Poses" expanded={showPoses} pressed={posed} onClick={() => setShowPoses((s) => !s)} compact={compact} />
        <PanelButton icon={Grid3x3} label="Wireframe" pressed={wireframe} onClick={() => setWireframe((w) => !w)} compact={compact} />
        {hotspots.length > 0 && (
          <PanelButton icon={Tag} label="ID labels" pressed={showHotspots} onClick={() => setShowHotspots((s) => !s)} compact={compact} />
        )}
        <PanelButton icon={RotateCcw} label="Reset view" onClick={() => apiRef.current?.reset()} compact={compact} />
        <PanelButton
          icon={hdLoading ? RefreshCw : Sparkles}
          spin={hdLoading}
          label={current?.lod === 0 ? 'HD detail on' : hdLoading ? 'Loading HD…' : `HD detail${hdBytes ? ` (${mb(hdBytes)})` : ''}`}
          pressed={current?.lod === 0}
          disabled={current?.lod === 0 || wantHD}
          onClick={() => setWantHD(true)}
          compact={compact}
        />
        {canFullscreen && (
          <PanelButton icon={fullscreen ? Minimize2 : Maximize2} label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullscreen} compact={compact} />
        )}
      </div>

      {showPoses && (
        <fieldset className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
          <legend className="px-1 text-xs font-semibold text-slate-400">Poses (blend between 0 and 1)</legend>
          {MORPHS.map(([key, label]) => (
            <label key={key} className="flex items-center gap-3 text-xs text-slate-300">
              <span className="w-36 shrink-0">{label}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={morphs[key]}
                onChange={(e) => setMorphs((m) => ({ ...m, [key]: Number(e.target.value) }))}
                className="flex-1 accent-teal-400"
                aria-label={`${label} pose amount`}
              />
              <span className="w-8 text-right tabular-nums text-slate-500">{morphs[key].toFixed(2)}</span>
            </label>
          ))}
          <div className="sm:col-span-2">
            <button type="button" onClick={() => setMorphs(NO_MORPHS)} disabled={!posed}
              className="text-xs font-semibold text-teal-400 hover:text-teal-300 disabled:text-slate-600 focus-visible:outline-none focus-visible:underline">
              Reset poses
            </button>
          </div>
        </fieldset>
      )}

      {posed && showHotspots && hotspots.length > 0 && (
        <p className="text-xs text-slate-500">ID labels are hidden while a pose is applied (they mark the plant at rest).</p>
      )}
      {note && <p className="text-xs text-amber-300" role="status">{note}</p>}
      {!compact && !fullscreen && (
        <p className="text-xs text-slate-500">
          Drag to rotate, pinch or scroll to zoom, right-drag or two fingers to pan. Double-click or double-tap a part to zoom to it.
          Keyboard: arrow keys rotate, + and − zoom, R resets.{autoHD ? ' HD detail loads when you zoom in close.' : ''}
        </p>
      )}
    </div>
  );
}
