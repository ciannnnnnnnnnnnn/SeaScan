// src/components/seagrass3d/SpeciesModel.jsx
// The "3D model" section of a species profile: one viewer, or for the
// look-alike pairs a Compare mode with two viewers whose cameras move together.
import React, { useMemo, useState } from 'react';
import { Columns2, Square } from 'lucide-react';
import SeagrassViewer from './SeagrassViewer';
import { LOOKALIKES, createCameraSync, displayName } from '../../lib/seagrassModels';

export function SeagrassCompare({ a, b }) {
  const sync = useMemo(() => createCameraSync(), []);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[a, b].map((key) => (
        <div key={key} className="space-y-2 min-w-0">
          <p className="text-sm font-semibold italic text-white">{displayName(key)}</p>
          <SeagrassViewer speciesKey={key} sync={sync} compact />
        </div>
      ))}
    </div>
  );
}

export default function SpeciesModel({ speciesKey, scientificName }) {
  const pair = LOOKALIKES[speciesKey];
  const [compare, setCompare] = useState(false);
  return (
    <div className="space-y-3">
      {pair && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950/40 border border-slate-800 px-3 py-2">
          <p className="text-xs text-slate-400">
            Often confused with <em className="text-slate-200">{displayName(pair.other)}</em>. Compare the {pair.features}.
          </p>
          <button
            type="button"
            onClick={() => setCompare((c) => !c)}
            aria-pressed={compare}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            {compare ? <Square className="w-3.5 h-3.5" aria-hidden="true" /> : <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />}
            {compare ? 'Show one model' : 'Compare side by side'}
          </button>
        </div>
      )}
      {compare && pair
        ? <SeagrassCompare a={speciesKey} b={pair.other} />
        : <SeagrassViewer speciesKey={speciesKey} scientificName={scientificName} />}
      <p className="text-xs text-slate-600">
        A typical plant built from published measurements; real plants vary with depth, light and sediment.
      </p>
    </div>
  );
}
