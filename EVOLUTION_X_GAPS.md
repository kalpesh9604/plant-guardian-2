# Evolution X feature gaps

This assessment describes the checked-out application before this milestone.
The existing Plant Intelligence workspace remains the home for its current views.

| Phase | Existing foundation | Gap and dependency |
| --- | --- | --- |
| 1 Onboarding | Manual plant creation, private photos, Gemini assessment, six catalog profiles | Add a confirmation-first draft flow, optional multi-photo identification, editable unknowns and provenance. Reuse plant creation and photo storage. |
| 2 Vision | Photo assessment, reference photos, selected-region color comparisons | Multi-view onboarding is the first step. Texture, image quality and growth-stage evaluation need validation. |
| 3 Language management | Owner-scoped chat, command palette, care logs | Add typed action proposals with explicit confirmation before writes. |
| 4 Environment | Environmental observations, soil samples, anomaly flags | Add compatibility and placement comparisons using recorded inputs. Weather requires an approved provider. |
| 5 Knowledge | Sourced six-species catalog, family links, research chat | Expand taxonomy and source metadata with verified references. |
| 6 Digital twin | Recorded state, timeline, changes and hypothetical scenarios | Compose identity and visual history from existing records. |
| 7 Collection | Collection summaries, shared symptoms and care activity | Workload, placement and collection reports need additional views. |
| 8 Care | Constraint ranking and linked reported outcomes | Add contextual alternatives and later-observation comparisons. |
| 9 Design | Responsive navigation, light/dark themes, existing component styles | Add restrained, accessible interactive cards and reduced-motion support. |
| 10 Experiences | Dashboard, reminders, memory journal, reports and command palette | Briefings, passports and exports can reuse these. Sharing needs a separate privacy design. |
| 11 Quality | Node tests and isolated Playwright suite | Extend tests with each milestone. |
| 12 Integration | Existing navigation and owner-scoped APIs | Integrate each completed flow and test responsive behavior. |

## Milestone order

1. Confirmation-first onboarding and private photo handling.
2. Recorded environmental compatibility and contextual care.
3. Confirmed conversational actions and collection planning.
4. Source-backed knowledge and history improvements.
5. Accessible visual polish and printable passports.

Live weather, external sharing and expanded research datasets require separate
provider, privacy and cost decisions. No live provider calls are required for tests.

## Session progress

| Phase | Integrated work | Remaining |
| --- | --- | --- |
| 1 | Confirmation-first onboarding, local name lookup, optional multi-photo Gemini identification and browser speech input. Signed drafts, source attribution and private photos use existing memory storage. | Profile editing after confirmation and broader source coverage. Voice availability depends on the browser. |
| 2 | Side-by-side comparison now preserves selected-region aspect ratio and reports local contrast and simple exposure flags. The digital twin displays recent private photos. | Validated segmentation, damage detection, growth-stage estimation and calibrated uncertainty. Contrast is an uncalibrated proxy. |
| 3 | Typed and optional voice commands preview changes before confirmation. Read-only explanations use recorded flags; balcony suggestions require a user-selected light category. | Broader language coverage and context-aware placement including outdoor conditions. |
| 4 | Saved placement comparisons distinguish entered, measured and estimated values. Seven-day workload estimates use recorded schedules. | Weather, seasonal adaptation, soil compatibility and comprehensive microclimate optimization. |
| 5 | Catalog expanded from six to twelve species. Family filters, glossary, comparison, propagation, flowering and separately linked pet-safety references are available for supported entries. | Broader taxonomy, companion planting evidence and more species-specific safety references. |
| 6 | Existing state, changes, evidence and scenario views now include private visual history and confirmed onboarding identity. | More complete historical state comparisons and visual milestone extraction. |
| 7 | Collection view adds documented diversity, same-species groups, growth milestones, record achievements, workload and a JSON summary export. | Collection-wide environmental optimization and a richer report across the entire history. Review is capped at 200 plants and 300 records per plant. |
| 8 | Existing ranking and explicitly linked reported outcomes remain available. Placement comparisons add context for review. | Integrate more environmental evidence into care ranking and compare later observations in greater detail. Effectiveness remains unproven. |
| 9 | Actual collection cards use responsive layered surfaces and mouse tilt, with reduced-motion support. Photos load privately on visibility. | Broader application-wide visual refinement and additional transitions. |
| 10 | Dashboard briefing, navigable care calendar, printable passport and existing journal and command palette are integrated. | QR profiles, privacy-controlled sharing and discovery challenges. The briefing is rule-based. |
| 11 | Local backend, lint, in-memory production build and isolated browser regression coverage extended. | Real Gemini verification requires explicit consent and existing credentials. |
| 12 | New flows use existing navigation, authentication and owner-scoped records. | Complete and validate remaining milestones before considering the platform finished. |

## Reference sources

The catalog summarizes linked [NC State Extension profiles](https://plants.ces.ncsu.edu/) for individual species. Supported pet-safety entries link to [ASPCA plant listings](https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants). A listing does not establish the identity of an uploaded plant or guarantee safe ingestion.

## Local verification

Run `npm run lint`, `npm --prefix server test` and `npm run test:browser` from the project root. The browser suite uses isolated local data and mocked Gemini responses. The optional live Gemini test is deliberately excluded.
