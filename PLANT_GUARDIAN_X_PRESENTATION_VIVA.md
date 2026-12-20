# Plant Guardian X Presentation and Viva Guide

## Two-minute introduction
Plant Guardian X is a full-stack plant-care platform for maintaining private plant collections and care histories. It uses a React frontend, Express API, SQLite persistence and JWT authentication. Optional backend Gemini integration provides plant-care chat and photograph assessment. Advanced modules include plant memory, digital twins, growth comparisons, botanical discovery and care strategy. The live frontend is on Vercel and the API is on Render.

## Five-minute demonstration
1. Open the public frontend and show the login/register experience.
2. Register or log in with a dedicated demo account.
3. Open the dashboard and collection.
4. Add a plant and show its profile.
5. Show care/reminder and memory features.
6. Open AI chat and ask for a brief pothos-care tip.
7. Open image assessment, upload a real plant photo and explain that output is assistive.
8. Show Plant Intelligence and one advanced report or growth view.
9. Resize to mobile and show navigation/layout.
10. Explain that no credentials or AI secrets are stored in frontend code.

## Architecture explanation
React calls a shared API client. Express validates and authenticates requests, routes them to services and persists data in SQLite. Gemini calls remain in backend routes. Render supplies environment variables and persistent storage. Vercel serves the compiled SPA and routes unknown paths to `index.html`.

## Database explanation
Users own plants and related records. Foreign keys and user IDs enforce or support isolation. Migration files initialize evolved features. Sensitive photos and assessments are linked to owners and can be returned only through authorized routes.

## Likely viva questions

1. **Why React and Vite?** Component-based UI, fast development/build tooling and SPA support.
2. **Why Express?** Lightweight routing and middleware for REST APIs.
3. **Why SQLite?** Simple persistent relational storage suitable for the current deployment and free hosting.
4. **How is authentication implemented?** bcrypt password hashing and signed JWT bearer tokens.
5. **Where are Gemini calls made?** Backend routes, never in the browser.
6. **How are secrets protected?** Environment variables on Render/Vercel and Git ignores for local `.env`.
7. **How does CORS work?** Explicit origin allowlist and preflight handling.
8. **What is trust proxy used for?** Correct client-IP/rate-limit behavior behind Render's proxy.
9. **How is JSON handled?** Raw text parsing for JSON plus explicit malformed-body 400 handling.
10. **How are uploads secured?** MIME allowlist, size limit and content-signature checks.
11. **How is data isolated?** Authenticated user ID and owner predicates in queries.
12. **What is a JWT?** Signed claims token used for subsequent authenticated requests.
13. **What happens if JWT expires?** Reauthentication is required.
14. **What is a digital twin?** A data-backed representation of plant state and recorded change.
15. **What is plant memory?** The timeline of assessments, observations, care outcomes and photos.
16. **How does chat retain context?** Persisted sessions/messages and selected plant context.
17. **How is Gemini response safety handled?** Backend validation/schema checks and cautious assistive messaging.
18. **Can AI confirm a diagnosis?** No; image output is assistive and uncertain.
19. **How are reminders implemented?** Schedule/reminder data and frontend calendar/reminder views.
20. **How are migrations managed?** Versioned migration files and startup migration execution.
21. **What is data lineage?** Traceable references between inputs, provider/model, analysis and output records.
22. **How are privacy consents enforced?** Purpose-specific consent checks before Gemini provider requests.
23. **How are rate limits implemented?** Express-rate-limit middleware with proxy-aware client identity.
24. **What is the foreign-key policy?** SQLite foreign-key enforcement enabled.
25. **How are API errors standardized?** Central error handler maps expected classes to safe JSON responses.
26. **How is malformed JSON prevented?** Backend parser/error handling and route validation.
27. **What happens for unauthorized CORS origins?** 403 and no allow-origin response header.
28. **How is the frontend deployed?** Vite build output on Vercel.
29. **How is the backend deployed?** Express service root in Render.
30. **How is SQLite production persistence handled?** Configured persistent database path/disk.
31. **What is `/api/health` used for?** Render health and database connectivity check.
32. **How are images loaded privately?** Owner-scoped image endpoints instead of public unrestricted storage.
33. **How are passwords stored?** bcrypt hashes, not plaintext.
34. **How are SQL injection risks reduced?** Parameterized better-sqlite3 statements.
35. **How is XSS reduced?** React escaping and CSP headers.
36. **How is CSRF considered?** JWT bearer auth and explicit CORS restrictions; state-changing cookies are not used.
37. **What is an SPA rewrite?** Vercel rewrites unknown routes to `index.html`.
38. **How is responsiveness implemented?** CSS layout/media queries and tested viewport widths.
39. **What are the main non-functional requirements?** Security, availability, privacy, usability and maintainability.
40. **What provider failures are handled?** Quota, unavailable model/service, timeout and invalid credentials.
41. **What is the biggest limitation?** External AI availability/accuracy and hosting configuration.
42. **How is provider result quality validated?** Response parsing/schema checks and cautious UI presentation.
43. **Why not run Gemini in frontend?** Protect API credentials and centralize consent/error handling.
44. **How are tests run?** Node test runner backend, npm lint/build and Playwright browser suite.
45. **How can deployment differ from local?** Environment variables, proxy topology and persistent storage.
46. **What is backup/recovery strategy?** Persistent SQLite disk and export/privacy features; full backup policy is hosting-dependent.
47. **What is collection intelligence?** Aggregated owner-scoped collection insights.
48. **What is an anomaly detector?** Compares compatible recorded measurements and explains changes.
49. **What is the research assistant?** Gemini research chat with catalog/source context and consent.
50. **What future work is proposed?** Push notifications, stronger offline sync, expanded datasets and provider fallback.

## Backup demo plan
If Gemini or hosting is unavailable, show local/previously captured chat and image screenshots, explain that the provider was unavailable, and demonstrate CRUD, care, Plant Intelligence and reports. Do not present captured output as a live successful request.

## Important limitations
AI outputs are assistive and not diagnoses. Live image and chat depend on provider quota/model/network status. Public mobile/browser automation was smoke-tested; all advanced features should be checked again in the target browser.
