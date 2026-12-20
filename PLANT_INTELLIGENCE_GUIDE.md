# Plant Intelligence workspace

Open **Plant Intelligence** in the navigation. The workspace extends Plant Memory and uses the signed-in user's records. It does not require hardware or a new external data service.

## Views

| View | Behavior |
| --- | --- |
| Digital twin | Derives the latest recorded state and the preceding state from up to 300 memory, care and soil records. Each value includes its source and date. Missing fields remain unknown. |
| Visual growth | Compares two private photos side by side, summarizes whole-frame colors and exposure, and optionally compares colors inside user-selected leaf regions. Notes, photo references and selected regions are saved in Plant Memory. Color and edge contrast cannot establish growth or damage. |
| Relationship graph | Explores recorded AI suggestions, treatment sequences and owner-entered source links. Supports explicit supporting and conflicting relationships. Co-occurrence does not establish causation. |
| Care strategy and simulations | Compares plans against entered visit budgets, broad sourced light guidance where available, and user preferences. Saves hypothetical scenarios and displays later observations separately. No biological outcome is predicted. |
| Anomaly investigation | Flags repeated symptom reports and unusual comparable environmental readings. The measurement rule uses at least three prior readings, median absolute deviation and a 10% baseline floor. Flags are review prompts. |
| Botanical discovery | Searches and compares a catalog of six species, with links to NC State Extension profiles. Catalog descriptions are general guidance. |
| Research assistant | Retrieves catalog summaries and the owner's source notes. The optional Gemini answer uses the existing chat consent, creates a saved conversation and supplies public catalog references. Check the original sources. |
| Collection intelligence | Summarizes shared reported symptoms, care activity, screening changes and matching catalog guidance. The summary covers up to 200 active plants and 300 records per plant. |
| Adaptive care | Links a recorded recommendation, intervention and outcome. Repeated linked outcomes can prompt review; the existing photo assessment prompt receives these summaries when available. No causal effect is inferred. |
| Resilience | Summarizes symptom-report dates and reported recovery outcomes. The reported improvement score is the percentage of clear outcomes marked improved, excluding unclear outcomes. It requires two clear outcomes and is not a validated biological resilience score. |
| Reports | Combines recorded state, changes, review flags, linked care, visual notes, hypothetical scenarios and references. Use the browser print dialog to save as PDF. |

## Data and privacy

The workspace uses existing owner-scoped plant memory and private photo endpoints. Graph links, visual notes and care-evidence links are saved as memory observations. Migration `006_care_scenarios` adds owner-scoped scenario storage and is included in account export. Existing records are not rewritten. Saved scenarios are hypothetical and do not change reminders or care schedules.

The local catalog summarizes these public sources with individual links in the interface.

- [Epipremnum aureum](https://plants.ces.ncsu.edu/plants/epipremnum-aureum/)
- [Monstera deliciosa](https://plants.ces.ncsu.edu/plants/monstera-deliciosa/)
- [Chlorophytum comosum](https://plants.ces.ncsu.edu/plants/chlorophytum-comosum/)
- [Zamioculcas zamiifolia](https://plants.ces.ncsu.edu/plants/zamioculcas-zamiifolia/)
- [Dracaena trifasciata](https://plants.ces.ncsu.edu/plants/dracaena-trifasciata/common-name/snake-plant/)
- [Ficus elastica](https://plants.ces.ncsu.edu/plants/ficus-elastica/common-name/rubber-plant/)

The catalog was reviewed on 2026-12-20. User-entered citations and AI suggestions remain unverified. Gemini requests require the existing consent and server configuration. No new provider or credential is required.

## Verification

Run `npm run lint` in the project root and `npm test` in `server`. The frontend production build uses `npm run build`. Tests use isolated databases and mocked provider responses. Live Gemini, scientific validation, comprehensive browser accessibility testing and production deployment are outside these checks.
