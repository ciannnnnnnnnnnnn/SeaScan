// src/data/modelMetrics.js
// Test-set results of the species model, shown on the "About the model" page.
// Values must come from your evaluation report - do not estimate them.
//
// Source: SeaScan v5 (trained 2026-11-28). Per-class report of its held-out
// test split (seascan_split/test, 1,088 photos) and the confusion matrix in
// public/model/confusion_matrix.png. The deployed float16 browser model was
// re-checked on the same photos with scripts/evaluate_models.mjs and gives the
// same 1,060 correct. Accuracy per species is one-vs-rest:
// (TP + TN) / all test photos.
export const MODEL_METRICS = {
  architecture: 'MobileNetV3 (transfer learning), converted to TensorFlow.js with float16 weight quantization',
  inputSize: '320 x 320 pixels',
  overallAccuracy: 97.4, // %, 1,060 of 1,088 test photos correct (97.43%)
  minimumPerSpecies: 85, // every species reached at least this on all four metrics
  confidenceThreshold: 70, // % - below this the app says "not sure, retake"
  gateThreshold: 87, // % - below this the gate says "doesn't look like seagrass"
  confusionMatrixImage: '/model/confusion_matrix.png',
  perSpecies: [
    { species: 'Cymodocea rotundata', testImages: 69, accuracy: 99.91, precision: 98.57, recall: 100, f1: 99.28 },
    { species: 'Cymodocea serrulata', testImages: 120, accuracy: 99.45, precision: 97.50, recall: 97.50, f1: 97.50 },
    { species: 'Enhalus acoroides', testImages: 161, accuracy: 99.72, precision: 99.38, recall: 98.76, f1: 99.07 },
    { species: 'Halodule pinifolia', testImages: 113, accuracy: 98.44, precision: 90.00, recall: 95.58, f1: 92.70 },
    { species: 'Halodule uninervis', testImages: 137, accuracy: 99.82, precision: 100, recall: 98.54, f1: 99.26 },
    { species: 'Halophila minor', testImages: 29, accuracy: 99.72, precision: 100, recall: 89.66, f1: 94.55 },
    { species: 'Halophila ovalis', testImages: 235, accuracy: 99.45, precision: 97.91, recall: 99.57, f1: 98.73 },
    { species: 'Syringodium isoetifolium', testImages: 98, accuracy: 98.53, precision: 94.57, recall: 88.78, f1: 91.58 },
    { species: 'Thalassia hemprichii', testImages: 126, accuracy: 99.82, precision: 99.21, recall: 99.21, f1: 99.21 },
  ],
};
