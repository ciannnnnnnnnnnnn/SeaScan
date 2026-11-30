// src/components/seagrass3d/ModelModal.jsx
// "View in 3D" dialog (used on the identification result). Escape, the close
// button or a click outside closes it; focus returns to the button that opened it.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Box, X } from 'lucide-react';
import SpeciesModel from './SpeciesModel';

export default function ModelModal({ speciesKey, scientificName, onClose }) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !document.fullscreenElement) onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-modal-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full sm:max-w-4xl max-h-[100dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="model-modal-title" className="text-base font-bold text-white flex items-center gap-2 min-w-0">
            <Box className="w-5 h-5 text-teal-400 shrink-0" aria-hidden="true" />
            <span className="truncate">3D model: <em>{scientificName}</em></span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close 3D viewer"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <SpeciesModel speciesKey={speciesKey} scientificName={scientificName} />
      </div>
    </div>,
    document.body,
  );
}
