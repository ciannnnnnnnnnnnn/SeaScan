// src/components/seagrass3d/SeagrassViewer.jsx
// <SeagrassViewer speciesKey="halophila_ovalis" />
//
// Light wrapper: nothing 3D is downloaded until the viewer is near the screen;
// then the three.js chunk (ViewerApp.jsx) and the model load. Shows a still
// picture with a clear message when WebGL is unavailable or loading fails, and
// pauses rendering while the viewer is off screen.
import React, { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { displayName, hasWebGL, stillUrl } from '../../lib/seagrassModels';

const ViewerApp = lazy(() => import('./ViewerApp'));
const HEIGHT = 'clamp(340px, 62vh, 560px)';
const WATER = '#0b3a46';

class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) {
    console.error('[SeaScan 3D]', error);
    this.props.onError?.();
  }

  render() { return this.state.failed ? null : this.props.children; }
}

function Still({ speciesKey, name, children, dim = false }) {
  return (
    <div data-theme="dark" className="relative rounded-2xl overflow-hidden border border-slate-800" style={{ height: HEIGHT, background: WATER }}>
      <img
        src={stillUrl(speciesKey)}
        alt={`Picture of the ${name} 3D model`}
        className={`absolute inset-0 w-full h-full object-cover ${dim ? 'opacity-40 blur-[2px]' : 'opacity-80'}`}
        loading="lazy"
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
      />
      {children}
    </div>
  );
}

function Loading({ speciesKey, name }) {
  return (
    <Still speciesKey={speciesKey} name={name} dim>
      <div className="absolute inset-0 flex items-center justify-center text-slate-200 text-sm" role="status">
        <span className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-950/70">
          <RefreshCw className="w-4 h-4 animate-spin text-teal-300 shrink-0" aria-hidden="true" />
          <span>Loading 3D model of <em>{name}</em>…</span>
        </span>
      </div>
    </Still>
  );
}

function Fallback({ speciesKey, name, reason, onRetry }) {
  return (
    <Still speciesKey={speciesKey} name={name}>
      <div className="absolute inset-x-0 bottom-0 p-4 bg-slate-950/90 flex flex-col sm:flex-row items-start sm:items-center gap-3" role="alert">
        <AlertCircle className="w-5 h-5 text-amber-300 shrink-0" aria-hidden="true" />
        <p className="text-sm text-slate-200 flex-1">{reason} Showing a still picture of the model instead.</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Try again
          </button>
        )}
      </div>
    </Still>
  );
}

export default function SeagrassViewer({ speciesKey, scientificName, sync = null, compact = false }) {
  const ref = useRef(null);
  const [near, setNear] = useState(false);       // start loading (once)
  const [visible, setVisible] = useState(false); // render frames only while on screen
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [webgl] = useState(() => hasWebGL());
  const name = scientificName || displayName(speciesKey);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (!('IntersectionObserver' in window)) { setNear(true); setVisible(true); return undefined; }
    const io = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
      if (entry.isIntersecting) setNear(true);
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Tab in the background: stop rendering as well.
  const [tabVisible, setTabVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  let body;
  if (!webgl) {
    body = <Fallback speciesKey={speciesKey} name={name} reason="This browser or device cannot show 3D models (WebGL is turned off or not supported)." />;
  } else if (failure) {
    body = (
      <Fallback
        speciesKey={speciesKey}
        name={name}
        reason={failure}
        onRetry={() => { setFailure(null); setAttempt((n) => n + 1); }}
      />
    );
  } else if (!near) {
    body = <Loading speciesKey={speciesKey} name={name} />;
  } else {
    body = (
      <Boundary key={attempt} onError={() => setFailure('The 3D viewer could not be loaded. Check your internet connection.')}>
        <Suspense fallback={<Loading speciesKey={speciesKey} name={name} />}>
          <ViewerApp
            key={`${speciesKey}-${attempt}`}
            speciesKey={speciesKey}
            name={name}
            visible={visible && tabVisible}
            onFatal={setFailure}
            sync={sync}
            compact={compact}
          />
        </Suspense>
      </Boundary>
    );
  }
  return <div ref={ref}>{body}</div>;
}
