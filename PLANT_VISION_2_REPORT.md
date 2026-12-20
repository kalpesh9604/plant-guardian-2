# Plant Vision Intelligence 2.0

## 1. Existing capabilities

The existing Visual growth view compares whole-frame and manually selected rectangular pixel summaries in the browser. Gemini provides separate photo assessments with schema validation and uncalibrated model estimates. The care engine uses rules. None of these paths previously generated leaf segmentation masks.

## 2. New segmentation and workspace

Open Plant Intelligence → Vision workspace. The workspace processes local images or an explicitly selected saved private photo. Images selected locally are processed in the browser and are not uploaded. The existing photo assessment and comparison views remain available.

The local baseline thresholds hue, saturation and brightness, smooths the binary mask and finds connected regions. Users can inspect the original or overlay, select regions, paint or erase mask pixels, undo, retry, import or download binary PNG masks, and split a connected region using two user-selected points. Seeded splitting partitions visible pixels by distance. It cannot recover hidden boundaries.

Selected regions report color fractions, local contrast, boundary length, shape ratios, color clusters and enclosed gaps. These are image observations. Shadows, variegation and mask errors can produce similar signals. Brown tissue can be missed by the automatic mask.

## 3. Dataset and licensing

The separate [vision-evaluation](vision-evaluation) directory contains nine procedural cases and three photographs with CC0 1.0 source listings. The [photo manifest](vision-evaluation/commons-manifest.json) records authors, source pages, license links, conditions and SHA-256 hashes.

- [Close-Up of Leaf](https://commons.wikimedia.org/wiki/File:Close-Up_of_Leaf.jpg) · Lyn Lomasi
- [Many green leaves](https://commons.wikimedia.org/wiki/File:Many_green_leaves.JPG) · gunthercox
- [Kalanchoe leaf spot](https://commons.wikimedia.org/wiki/File:Kalanchoe_pinnata-_Leaf_spot.jpg) · Plant pests and diseases

Green appearance does not establish plant health. These images are a small convenience sample and are not representative. The synthetic cases cover neutral, dark, busy and green backgrounds, overlapping regions, spots, gaps and an empty scene.

The three files in [annotation-drafts](vision-evaluation/annotation-drafts) contain automatic starting masks. They are unreviewed and excluded from accuracy metrics. To review one, open it through **Open evaluation case**, correct the mask, inspect the entire image, and check the manual verification box before downloading a new case. Independent annotation is preferable to reviewing an algorithm's own prediction. Import or export does not write to the plant database.

## 4. Evaluation results

Run `node vision-evaluation/evaluate.mjs` for the synthetic manifest. Pass one or more reviewed case JSON paths to evaluate them, or add `--json` for per-case results. Run `node vision-evaluation/prepare-commons.mjs` to verify image hashes and inspect local photograph segmentation. Add `--out NEW_DIRECTORY` to create fresh unreviewed drafts. Existing output files are never overwritten.

The nine synthetic cases produced mean IoU 68.7%, Dice 73.0%, precision 79.3% and recall 86.7%. Six of eight positive cases passed IoU 0.5, giving a 37.5% failure rate. One empty case had no false foreground. Undefined denominators are excluded from each mean. These figures describe only the generated fixtures.

The three real photographs yielded 5, 1 and 2 connected regions respectively. All received a medium review priority. No real-photo accuracy metrics are available because no masks have been independently verified.

## 5. Confidence

Review priority is an ordinal heuristic using exposure, contrast, foreground coverage and connected regions. It is not a probability. Evaluation groups positive cases by priority and reports mean IoU and the number reaching IoU 0.5. The synthetic low-priority group had one case at IoU 1.0, the medium group had six with mean IoU 74.9% and four passing, and the high group had one at IoU 0.0. These small groups do not establish calibration.

## 6. Browser tests

The isolated Chromium suite passed 37 tests, including local image errors, dark images, mask validation, editing, seeded splitting, comparison and case export. No live Gemini requests were made.

## 7. Backend and frontend tests

The Node suite passed 34 tests. Frontend lint and the production Vite compilation passed. Run `npm --prefix server test` for Node tests, `npm run lint` for lint and `npm run test:browser` for browser tests. The production compilation was checked in memory with the project configuration. No backend API or database migration was needed.

## 8. Limitations

Color thresholding can include green backgrounds or omit dark, brown and variegated leaves. Touching leaves merge automatically. Two-point splitting and brush corrections are manual and cannot determine occluded geometry. Exported evaluation masks describe foreground only and do not preserve instance partitions. The evaluation does not establish diagnosis, damage detection accuracy, or real-world confidence calibration.

## 9. Next improvement

Collect independently annotated, licensed photographs across lighting, backgrounds, species and damage patterns. Reserve a separate test set and evaluate instance boundaries and review-priority calibration before replacing the baseline with a trained model.
