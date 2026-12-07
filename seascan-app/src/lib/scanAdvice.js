// src/lib/scanAdvice.js
// Advice for a scan the model is unsure about: what to look for on each likely
// species, how to tell the known look-alike pairs apart, and what to photograph
// for a retake. Keys are the model labels with spaces ("Halodule uninervis").
// Measurements follow the Digital Library profiles.

/** One line per species: the feature to look for on the plant. */
export const LOOK_FOR = {
  'Cymodocea rotundata': 'Ribbon leaves 2–5 mm wide with a smooth, rounded tip.',
  'Cymodocea serrulata': 'Ribbon leaves 4–12 mm wide with a toothed (serrated) tip.',
  'Enhalus acoroides': 'Very wide (10–20 mm), long leaves whose edges are rolled around a tough fibre.',
  'Halodule pinifolia': 'Very narrow flat leaves (0.6–1.2 mm) with a rounded tip.',
  'Halodule uninervis': 'Narrow flat leaves (1–3.5 mm) with a three-pointed tip.',
  'Halophila minor': 'Small oval blades, 8–13 mm long and under 5 mm wide.',
  'Halophila ovalis': 'Oval, paddle-shaped blades 1–4 cm long, in pairs on short stalks.',
  'Syringodium isoetifolium': 'Round (cylindrical) leaves 1–2 mm thick that taper to a point.',
  'Thalassia hemprichii': 'Ribbon leaves 4–10 mm wide, often slightly curved, with a rounded, finely toothed tip.',
};

/** The look-alike pairs the model mixes up most, and how a person tells them apart. */
const PAIRS = [
  {
    species: ['Halodule uninervis', 'Halodule pinifolia'],
    feature: 'the leaf tip',
    tip: 'Look closely at the tip of a leaf: three points means Halodule uninervis; a rounded tip means Halodule pinifolia. H. pinifolia leaves are also narrower (about 1 mm).',
  },
  {
    species: ['Halophila ovalis', 'Halophila minor'],
    feature: 'the blade size',
    tip: 'Measure a blade: Halophila minor blades are small (8–13 mm long, under 5 mm wide); Halophila ovalis blades are larger (1–4 cm long) with more cross veins.',
  },
  {
    species: ['Cymodocea rotundata', 'Cymodocea serrulata'],
    feature: 'the leaf tip',
    tip: 'Look at the leaf tip: smooth and rounded means Cymodocea rotundata; small teeth along the tip mean Cymodocea serrulata, which also has wider leaves (4–12 mm).',
  },
  {
    species: ['Syringodium isoetifolium', 'Halodule uninervis'],
    feature: 'the leaf shape',
    tip: 'Roll a leaf gently between your fingers: round like a noodle means Syringodium isoetifolium; flat means Halodule.',
  },
  {
    species: ['Syringodium isoetifolium', 'Halodule pinifolia'],
    feature: 'the leaf shape',
    tip: 'Roll a leaf gently between your fingers: round like a noodle means Syringodium isoetifolium; flat means Halodule.',
  },
  {
    species: ['Thalassia hemprichii', 'Cymodocea rotundata'],
    feature: 'the leaf tip and shape',
    tip: 'Thalassia hemprichii leaves are often slightly curved with a finely toothed tip; Cymodocea rotundata leaves are straight with a smooth tip.',
  },
  {
    species: ['Thalassia hemprichii', 'Cymodocea serrulata'],
    feature: 'the leaf shape and tip',
    tip: 'Both can have toothed tips. Thalassia hemprichii leaves are often slightly curved with only fine teeth; Cymodocea serrulata leaves are straight with clearer teeth at the tip.',
  },
  {
    species: ['Enhalus acoroides', 'Thalassia hemprichii'],
    feature: 'the leaf width and edges',
    tip: 'Enhalus acoroides leaves are much wider (10–20 mm) and very long, with edges rolled around a tough fibre; Thalassia hemprichii leaves are 4–10 mm wide.',
  },
];

/** What to photograph for a retake, by genus. */
const RETAKE_BY_GENUS = {
  Cymodocea: 'Get close to the tip of one leaf, so its shape and any teeth are sharp.',
  Thalassia: 'Show a few whole leaves and their tips, close enough to see the tip edges.',
  Enhalus: 'Show the leaf width and edges; a close-up of the leaf edge helps.',
  Halodule: 'Get very close to a single leaf tip — the tip shape separates the Halodule species.',
  Halophila: 'Photograph several whole blades from above, so their size and veins show.',
  Syringodium: 'Show a few leaves side-on, so their round shape is visible.',
};

const genusOf = (name) => name.split(' ')[0];

/** The look-alike tip for two species, or null if they are not a known pair. */
export function pairTip(a, b) {
  return PAIRS.find((p) => p.species.includes(a) && p.species.includes(b) && a !== b) || null;
}

/**
 * Advice for a low-confidence (or close) result.
 * predictions: [{ name, pct }] sorted high to low.
 * Returns { candidates, pair, retakeTips }.
 *   candidates  the likely species (top 3, at least 5% each), each with lookFor
 *   pair        the look-alike tip for the top two, or null
 *   retakeTips  what to photograph, one line per genus among the candidates
 */
export function scanAdvice(predictions = []) {
  const candidates = predictions
    .slice(0, 3)
    .filter((p, i) => i === 0 || p.pct >= 5)
    .map((p) => ({ ...p, lookFor: LOOK_FOR[p.name] || null }));

  const pair = candidates.length >= 2 ? pairTip(candidates[0].name, candidates[1].name) : null;

  const genera = [...new Set(candidates.map((c) => genusOf(c.name)))];
  const retakeTips = genera.map((g) => RETAKE_BY_GENUS[g]).filter(Boolean);

  return { candidates, pair, retakeTips };
}

/**
 * For a confident result: a look-alike warning when the runner-up is a known
 * look-alike that still scored at least `minPct` percent. Null otherwise.
 * 10% was chosen on 117 confident test scans (13 of them wrong): it flags 4 of
 * the wrong answers, each time naming the true species, and none of the
 * correct ones. At 20% it flagged none; at 5% one flag named the wrong species.
 */
export function closeLookAlike(predictions = [], minPct = 10) {
  const [top, second] = predictions;
  if (!top || !second || second.pct < minPct) return null;
  const pair = pairTip(top.name, second.name);
  return pair ? { other: second, ...pair } : null;
}
