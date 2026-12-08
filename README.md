# SeaScan

Seagrass identification and distribution system for Mati City (DORSU BSIT capstone).

- **Run locally:** `cd seascan-app`, `npm install`, copy `.env.example` to `.env`, `npm run dev`
- **Set up Supabase and deploy:** see [DEPLOYMENT.md](DEPLOYMENT.md)
- **Requirements status:** see [CHECKLIST.md](CHECKLIST.md)
- **Backend API (Flask):** `pip install -r requirements.txt`, `python app.py`; endpoints are listed in [DEPLOYMENT.md](DEPLOYMENT.md), step 8
- **Database:** versioned SQL in `supabase/migrations/`
- **Models:** float32 originals in `seascan-app/model-source/`; `node seascan-app/scripts/quantize_models.mjs` writes the float16 copies the app loads
- **Server-side identification:** `seascan_inference.py` + ONNX models in `server_models/` (made from `model-keras/*.keras` by `scripts/convert_models_onnx.py`)
- **Model evaluation:** `node seascan-app/scripts/evaluate_models.mjs` (per-species metrics and confusion matrix; needs `seascan-app/test_photos/<Species>/`)
- **3D seagrass viewer:** see [3D seagrass models](#3d-seagrass-models) below

## 3D seagrass models

The species profile, the scan result ("View in 3D") and the library use the 9 models in
`seascan-app/public/models/seagrass/`. These are web copies (Meshopt geometry, WebP textures)
made from the originals in `3D/<species>/<species>_LOD0..3.glb`, which stay outside the app.
The originals (models, `.blend` sources, textures, renders) are stored with Git LFS: run
`git lfs install` once before cloning, or `git lfs pull` after, to get the real files.

**Add or replace a model**

1. Put the four files in `3D/<species_key>/` (for example `3D/halophila_ovalis/halophila_ovalis_LOD0.glb` to `_LOD3.glb`) and, for the still picture, `3D/renders/<species_key>_hero.png`.
2. For a new species, add its key to `SPECIES` in `seascan-app/scripts/optimize-models.mjs` and its scientific name to `KEYS_BY_NAME` in `seascan-app/src/lib/seagrassModels.js` (and to `LOOKALIKES` there if it has a look-alike).
3. From `seascan-app/`: `npm run optimize-models -- <species_key>` (or with no name for all), then `npm run verify-models`. The check compares every web copy with its original (bones, skin weights, the 5 poses, the sway clip) and must say "All files passed".
4. Commit the files in `public/models/seagrass/`. `manifest.json` gets a new version, so browsers fetch the new model instead of a cached one.

**Edit the hotspots** (the labelled dots on identification features)

They are in `seascan-app/public/models/seagrass/hotspots.json`: per species, a list of
`{ "id", "label", "text", "position": [x, y, z] }`, with the position in metres in the model's
own coordinates. No code changes are needed: edit the file, commit it, and the next deploy
serves it (the app always re-checks this file, so it is not stuck in browser caches). To find a position, run
`npm run dev`, turn on "reduce motion" in your system settings (so the plant stops swaying),
open the species and click the model: the browser console prints the clicked position, ready to paste.
