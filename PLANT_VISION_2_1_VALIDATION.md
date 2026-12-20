# Plant Vision Intelligence 2.1 validation

## Scope and evidence

The existing browser detector used HSV thresholds, neighborhood smoothing and connected components. It identified color regions, not verified individual leaves. The existing brush, binary PNG import and two-point region split remain available. The split partitions visible pixels by distance and cannot recover occluded boundaries. Gemini and biological assessments are separate from this local segmentation path.

The original detector remains available as `color-components-v1`. The current detector is `color-components-v2`. No database migration, production configuration change or external AI call was needed.

## Real photographs

The [Commons manifest](vision-evaluation/commons-manifest.json) contains three local photographs with source, author, license and SHA-256. The source pages identify them as CC0 1.0.

| Photograph | Attribution | Observations and limits |
| --- | --- | --- |
| [Close-Up of Leaf](https://commons.wikimedia.org/wiki/File:Close-Up_of_Leaf.jpg) | Lyn Lomasi | Close-up with visible markings and background foliage. Species and health unverified. |
| [Many green leaves](https://commons.wikimedia.org/wiki/File:Many_green_leaves.JPG) | gunthercox | Dense foliage with light and shadow. Species and health unverified. |
| [Kalanchoe leaf spot](https://commons.wikimedia.org/wiki/File:Kalanchoe_pinnata-_Leaf_spot.jpg) | Plant pests and diseases | Source identifies Kalanchoe pinnata and describes a spot of undetermined cause. |

The [blind images](vision-evaluation/blind-images) contain analysis-resolution pixels and provenance without predicted masks. The existing [drafts](vision-evaluation/annotation-drafts) contain automatic masks and are excluded from accuracy scores. The dataset validation command verified the three source hashes, provenance, distinct pixels and correspondence with the drafts.

This is a small convenience sample. It does not establish coverage across species, damage, camera angles, image quality or lighting. No independently adjudicated real-photo masks are available. Real-photo IoU, Dice, precision, recall, failure rate and category performance are therefore **unavailable**.

## Annotation and quality control

The [annotation guide](vision-evaluation/ANNOTATION_GUIDE.md) defines a blind workflow for two distinct annotators and a third adjudicator. Each annotator starts with an empty mask. The adjudicator compares the two masks, corrects disagreements and reviews the final image. The local validation tool checks matching pixels, provenance, categories, distinct IDs and attestation fields before writing a new case. Agreement IoU and Dice are available before adjudication.

IDs and attestations are self-reported. The software cannot establish that different people actually worked independently. Keep the original submissions and verify that separation. Masks represent visible foreground, including discolored tissue, and do not identify separate overlapping instances.

## Detector changes

- Low-exposure images meeting conservative brightness and dark-pixel criteria receive a bounded brightness adjustment before color detection. The original image-quality measurements remain visible and adjusted results receive high review priority.
- Small enclosed yellow or brown patches are recovered when their entire connected gap is colored. Neutral, transparent, large and boundary-connected gaps remain unfilled.
- The original detector is retained for direct comparison. Automatic overlap separation, semantic recognition of green backgrounds and instance-level boundary evaluation remain unsolved. Manual editing and splitting remain available.

These changes address observed synthetic failure modes. Their benefit on real photographs remains unverified.

## Synthetic benchmark

Nine procedural fixtures were evaluated separately from the real photographs. Means omit undefined denominators. Failure means IoU below 0.5 on a nonempty truth mask. The empty fixture produced no false foreground in either version.

| Version | Mean IoU | Dice | Precision | Recall | Failure rate |
| --- | ---: | ---: | ---: | ---: | ---: |
| v1 | 68.7% | 73.0% | 79.3% | 86.7% | 3/8, 37.5% |
| v2 | 81.2% | 85.5% | 81.9% | 99.2% | 2/8, 25.0% |

| Fixture | v1 IoU | v2 IoU | v2 Dice | v2 precision | v2 recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single | 100% | 100% | 100% | 100% | 100% |
| Separate | 100% | 100% | 100% | 100% | 100% |
| Overlap | 100% | 100% | 100% | 100% | 100% |
| Spots | 93.9% | 93.9% | 96.9% | 100% | 93.9% |
| Hole | 100% | 100% | 100% | 100% | 100% |
| Dark | 0% | 100% | 100% | 100% | 100% |
| Green background | 25.9% | 25.9% | 41.1% | 25.9% | 100% |
| Busy | 29.6% | 29.6% | 45.7% | 29.6% | 100% |
| Empty | — | — | — | — | — |

The overlap result measures foreground union only. It gives no evidence of individual leaf separation.

### Category results

The v2 synthetic mean IoU by lighting was 78.5% for even lighting (8 fixtures) and 100% for low lighting (1). By background it was 99.0% for neutral (7), 29.6% for complex (1), and 25.9% for green (1). By overlap it was 78.5% for none (8) and 100% for present (1). Empty-mask IoU is undefined and omitted from means. Angle and image-quality categories are unknown for all nine fixtures. Real-photo category results are unavailable.

## Confidence and uncertainty

Image quality reports exposure and local contrast. Segmentation review priority is an ordinal heuristic based on quality flags, coverage and connected regions. Low-exposure adjustment forces high priority. Biological interpretation is a separate step and cannot be inferred from mask quality.

On positive synthetic fixtures, v2 low priority contained 1 case at mean IoU 100%, medium contained 6 at 74.9%, and high contained 1 at 100%. The high-priority dark fixture improved after adjustment. These small groups do not support calibrated probabilities or a reliable confidence ordering. No real-photo calibration was possible.

## Workspace and tools

Open **Plant Intelligence → Vision workspace → Validation workspace**. The interface supports blind annotation, adjudication, original and mask views, prediction differences, per-image metrics, category summaries, review groups and a failure filter. Files are processed locally and are not saved to user plant records. Unverified masks are labelled as drafts.

```powershell
node vision-evaluation/validate-dataset.mjs
node vision-evaluation/evaluate.mjs --with-photos
node vision-evaluation/evaluate.mjs path/to/reviewed-case.json --json
node vision-evaluation/validate-annotations.mjs first.json second.json --adjudicated third.json --out new-case.json
```

## Tests

| Check | Result |
| --- | --- |
| Backend and vision Node tests | 38 passed, 0 failed |
| Frontend lint | Passed |
| Production Vite compilation | Passed in memory without replacing build output |
| Isolated Chromium regression suite | 38 passed, 0 failed |
| Dataset validation | 3 licensed source records passed, 0 adjudicated cases |
| Synthetic metric comparison | 9 fixtures evaluated for both versions |

The browser workflow test used generated test images and simulated annotator identities. It verified annotation, adjudication and evaluation interactions. It provides no evidence of real human independence. No live Gemini requests were made.

## Remaining work

Collect a larger licensed, diverse photo set and assign independent annotators and adjudicators. Reserve a held-out set before tuning. Record category labels consistently, evaluate real-photo and instance-level accuracy, and assess review priority against held-out quality before considering probability calibration. Green backgrounds and merged leaves remain important failure cases.
