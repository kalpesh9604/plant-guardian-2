# Plant Vision 2.2 real dataset

## Availability

The new [registry](vision-evaluation/real-v2-2/manifest.json) contains **160 real photographs** from PlantVillage. All files are present locally and passed the source-hash and image-decoding audit. The [audit](vision-evaluation/real-v2-2/audit.json) contains dimensions, coverage and duplicate-check results.

| Coverage | Available evidence |
| --- | --- |
| Source-labeled species | Apple, bell pepper, cherry, grape, peach, potato, strawberry and tomato, 20 each |
| Source labels | 70 healthy-labeled and 90 disease-labeled images |
| Resolution | 160 images at 256 × 256 pixels |
| Lighting, background, overlap, angle, environment and shape | Unknown pending review |
| Independent leaf annotations | 0 |
| Adjudicated final annotations | 0 |

The source labels describe the upstream classification categories. They do not establish biological diagnosis or provide leaf boundaries. PlantVillage mainly contains controlled-background photographs. Outdoor scenes, complex backgrounds, overlapping leaves, lighting variation and higher resolutions remain underrepresented or unverified. The three earlier Commons photos and synthetic fixtures remain separate from this registry.

## Source and licensing

The images come from the pinned [PlantVillage revision](https://github.com/spMohanty/PlantVillage-Dataset/tree/7f7ecc7e1eaca78107e3affe7cb5abd9427e139a). The [dataset card](https://github.com/spMohanty/PlantVillage-Dataset/blob/7f7ecc7e1eaca78107e3affe7cb5abd9427e139a/README_HF.md) identifies CC BY-SA 3.0. Attribution is to Sharada Mohanty, David Hughes and Marcel Salathé, PlantVillage. Each registry entry records its source page, download URL, license link, Git blob hash, SHA-256 and upstream leaf-group identifier.

The source photographs are unmodified copies. Retain attribution, the [CC BY-SA 3.0 license](https://creativecommons.org/licenses/by-sa/3.0/) and applicable share-alike terms when redistributing adaptations. Keep annotation provenance and license information with derived masks.

The importer selected ten distinct published leaf groups per source category across 16 categories. It used a deterministic hash ordering within each category. GitHub truncates its recursive listing, so the returned listing is the sampling frame for categories present there. Categories absent from that listing were fetched separately. This is a convenience sample and is not statistically representative.

## Splits

| Split | Photos | Use |
| --- | ---: | --- |
| Training | 96 | Future training or annotation practice |
| Development | 32 | Development evaluation and error analysis |
| Final | 32 | Held-out evaluation after decisions are frozen |

Each source category contributes six training, two development and two final images. The 160 published leaf-group identifiers are distinct. Group metadata reduces known same-leaf leakage. It cannot rule out the same plant, acquisition session or unrecorded near duplicates across splits. The evaluator never scores training data and accepts development or final splits, with final as the default.

Do not tune thresholds, select models or adjust rules using final annotations or final scores. Restrict access to final files through your team’s storage permissions and record the model revision before evaluation. Local files alone cannot enforce that organizational restriction.

## Annotation workflow

Open **Plant Intelligence → Vision workspace → Validation workspace → Real dataset**. Select the local `vision-evaluation/real-v2-2` folder. The browser verifies each opened photo’s SHA-256 before displaying it.

1. Assign two distinct people to each image. Each selects **Blind annotator**, enters a pseudonymous ID and marks visible leaves separately without viewing predictions or the other annotation.
2. Paint visible damage within each leaf when appropriate. Exclude background, holes and occluded tissue. Keep distinct visible leaf regions separate. Set observed conditions when supported and leave uncertain values unknown.
3. Review the whole image and download each blind annotation. Keep the files and their provenance separately. Resume requires the same annotator ID.
4. A third person selects **Adjudicator**, loads both submissions, compares foreground, damage and matched leaves, and resolves disagreements. Download the adjudicated final.
5. Import completed finals to view their status. Use **Evaluate held-out finals** only after freezing the detector and the evaluation protocol.

The validator rejects overlapping leaf masks, damage outside its leaf, invalid dimensions, empty leaf regions, mismatched image IDs or hashes, duplicate annotator identities and unconfirmed empty images. An explicitly confirmed image with no visible leaves is supported. The workflow checks local ownership and role separation through self-reported IDs. It does not authenticate people or enforce filesystem permissions. Independent human assignment and review remain necessary.

Browser drafts and imported status are session-local. Download completed work and retain originals before closing the browser. No personal plant records or database tables are modified.

## Evaluation and quality control

```powershell
node vision-evaluation/audit-real-dataset.mjs
node vision-evaluation/finalize-real.mjs first.json second.json adjudicator-or-final.json NEW_final.json
node vision-evaluation/evaluate-real.mjs --split development --out NEW_dev_report.json dev_final.json
node vision-evaluation/evaluate-real.mjs --split final --out NEW_final_report.json final1.json final2.json
```

Output files must be new. The dataset audit checks source hashes, licensing metadata, unique IDs and leaf groups, image decoding and dimensions. A 64-bit horizontal difference hash flags candidate near duplicates at Hamming distance four or less. It found zero candidates in this sample. That check does not prove the absence of duplicates.

The evaluator reports per-image foreground IoU, Dice, precision and recall, mean and median values, failure rate, lighting/background/overlap groups and review-priority groups. Failure means IoU below 0.5. Undefined denominators are omitted from each metric. Review priority is an uncalibrated heuristic. Instance matching during adjudication uses greedy one-to-one IoU matching at 0.5. Damage masks are annotation evidence, and the current detector does not predict damage instances.

**Real-photo segmentation results are unavailable.** No independent masks or adjudicated finals have been supplied. No accuracy, failure rate or confidence calibration is claimed for these photographs. Synthetic results remain in the [2.1 report](PLANT_VISION_2_1_VALIDATION.md) and are never pooled with real results.

## Verification

The source audit passed for 160 files. Backend and vision tests passed 41/41. The isolated Chromium regression suite passed 39/39, including simulated annotation ownership and adjudication. Frontend lint and the in-memory production build passed. Browser test annotations use simulated identities and provide no independent human evidence.

## Next milestone

Assign independent annotators and adjudicators to a first development batch. Add separately licensed field photographs with documented capture groups, varied resolutions and overlapping leaves. Review duplicate candidates and freeze a held-out set before any tuning. Evaluate the final set only after the detector and protocol are fixed.
