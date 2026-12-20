# Evolution X engineering report

## 1. Existing features reused

The application already provided authentication, plant CRUD, private photo storage, plant memory, evidence-based state, care logs, source-linked research, scenario comparisons, reminders, reports and a Playwright harness. The new flows extend these components and APIs.

## 2. New features

Confirmation-first onboarding accepts a name or up to three photos, supports optional browser speech input, and saves an editable profile after review. Placement reviews compare recorded or estimated inputs against catalog light guidance and optional owner-entered ranges. Assistant commands support previewed changes, evidence summaries and light-based balcony suggestions.

The catalog now contains twelve species, family browsing, a glossary and additional reference metadata. Collection summaries include diversity, same-species groups, growth records, workload estimates and downloadable JSON. Care comparisons show recent recorded context. The digital twin displays recent private photos and links to comparisons.

## 3. Database changes

No new migration was needed. Onboarding profiles, placement reviews and photo references use existing plant-memory and private-photo tables. Onboarding saves are transactional and retry-safe. Existing records were not modified during development or testing.

## 4. New APIs

All routes require authentication and enforce ownership.

- `POST /api/onboarding/suggest` and `POST /api/onboarding/confirm`
- `GET /api/onboarding/plants/:id/profile`
- `GET` and `POST /api/intelligence/plants/:plantId/placement-reviews`

The existing collection summary, botanical library and care comparison responses were extended.

## 5. AI integrations

Photo identification uses the existing Gemini configuration, with explicit per-request permission and the existing photo-consent setting. Drafts validate provider output and distinguish catalog data, suggestions and unknown values. Safety claims require catalog references. The existing research assistant remains available.

## 6. UI and UX

Onboarding is available from Add a plant. Environment planning, visual history, passport printing and collection exports are in Plant Intelligence. The AI Assistant includes command previews. The dashboard includes a rule-based daily briefing and Reminders includes a navigable weekly calendar.

## 7. 3D and performance

Collection cards use CSS perspective and bounded pointer tilt. Updates are scheduled with requestAnimationFrame, photos load when cards enter view, and reduced-motion and coarse-pointer settings disable tilt. No 3D library was added.

## 8. Backend tests

The isolated Node test suite passed 28 tests. It covers ownership, input validation, transactional onboarding, catalog provenance, placement, collection analysis, care context, persistence and migrations.

## 9. Frontend tests

Lint passed without warnings. The Vite production compilation passed with output held in memory to preserve existing build files.

## 10. Browser tests

The isolated Chromium Playwright suite passed 34 tests. Coverage includes onboarding, command confirmation, placement persistence, visual comparison, catalog browsing, collection export, passport printing, care calendar and responsive navigation.

## 11. Real AI verification

Gemini was mocked in automated tests. No live provider request was made, and real identification accuracy and provider availability remain unverified.

## 12. Known limitations

Visual contrast and exposure checks are uncalibrated and cannot establish diagnoses or growth measurements. Placement uses supplied values and broad catalog guidance. Care rankings describe logistical fit and broad light guidance. The briefing is rule-based. Catalog entries and pet safety references cover only a small subset of species. Voice input depends on browser support and may use an online speech service.

## 13. Remaining roadmap

See [the phase checklist](EVOLUTION_X_GAPS.md) for remaining work. The highest-value next milestone is a validated visual evaluation dataset and methodology for leaf segmentation and uncertainty. Subsequent work includes deeper environmental care integration, broader source coverage and privacy-controlled sharing.

No deployment, publishing, Git staging, commits or pushes were performed.
