// src/components/seagrass3d/SpeciesModel.jsx
// The "3D model" section of a species profile: the viewer, plus a note naming
// the species it is most often confused with (for the look-alike pairs).
import React from 'react';
import SeagrassViewer from './SeagrassViewer';
import { LOOKALIKES, displayName } from '../../lib/seagrassModels';

export default function SpeciesModel({ speciesKey, scientificName }) {
  const pair = LOOKALIKES[speciesKey];
  return (
    <div className="space-y-3">
      {pair && (
        <p className="text-xs text-slate-400 rounded-xl bg-slate-950/40 border border-slate-800 px-3 py-2">
          Often confused with <em className="text-slate-200">{displayName(pair.other)}</em>. Check the {pair.features}.
        </p>
      )}
      <SeagrassViewer speciesKey={speciesKey} scientificName={scientificName} />
      <p className="text-xs text-slate-600">
        A typical plant built from published measurements; real plants vary with depth, light and sediment.
      </p>
    </div>
  );
}
