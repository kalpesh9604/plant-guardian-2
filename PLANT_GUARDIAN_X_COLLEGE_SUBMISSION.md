# Plant Guardian X College Submission

## Project abstract
Plant Guardian X is a full-stack plant-care and plant-intelligence application. It combines plant records, care schedules, reminders, plant-memory timelines, botanical information, Gemini-assisted guidance, photograph assessment, digital-twin and growth-analysis features in one responsive web application.

## Problem statement
Plant owners often need to track multiple care schedules and interpret plant-health observations across time. This project provides a structured collection and care-history system, with optional AI-assisted guidance and image assessment for additional context.

## Objectives
- Maintain a private, owner-scoped plant collection.
- Record care, observations, health assessments and photographs.
- Provide reminders and care guidance.
- Support optional Gemini-assisted plant-chat and photograph assessment.
- Present advanced plant-intelligence analyses and printable reports.
- Provide secure public frontend/backend deployment.

## Technology stack
- Frontend: React 19, Vite.
- Backend: Node.js, Express.
- Database: SQLite.
- Authentication: JWT and bcrypt.
- AI: Google Gemini through the backend `@google/genai` SDK.
- Hosting: Vercel frontend and Render backend.

## System architecture
The Vercel-hosted React frontend communicates with the Render-hosted Express API. Gemini credentials remain in the backend environment. SQLite persists application data through the configured production database path and persistent disk.

## Database
SQLite tables cover users, plants, care logs, reminders, chat sessions/messages, plant memory, photos, privacy consents, soil and propagation records, analysis lineage and related intelligence features. Foreign-key and migration behavior is exercised by backend tests.

## Functional modules
Authentication, plant collection and profiles, onboarding, care schedules/reminders, AI assistant, image assessment, memory, digital twin, growth comparison, relationship graph, botanical discovery, care strategy, anomaly detection, collection intelligence, reports, privacy/consent, data quality and Plant Vision tools are implemented in the application.

## Security
- Passwords are hashed.
- Protected APIs require JWT authentication.
- Plant and memory operations are owner-scoped.
- CORS uses explicit allowed origins.
- JSON input is validated and malformed JSON returns 400.
- Uploaded images are validated by MIME type and content signature.
- Gemini and JWT secrets remain server-side.
- Sensitive operational logs do not include request bodies or secrets.

## Testing methodology
Automated backend tests cover routes, database behavior, auth ownership, CORS, malformed JSON, proxy/rate-limit behavior and image validation. Frontend lint and production builds are run after changes. Playwright public-browser checks cover page load and responsive viewport rendering.

## Verified public results
- Frontend load: PASS.
- Backend health: PASS.
- Allowed-origin CORS health: PASS.
- OPTIONS preflight: PASS.
- Unauthorized origin rejection: PASS.
- Registration/login/JWT: PASS.
- Protected plant CRUD: PASS.
- Real production Gemini chat: PASS.
- Real production Gemini image analysis: PASS.
- Public desktop/laptop/tablet/mobile/small-mobile rendering smoke checks: PASS.

## Known limitations
AI output is assistive and may be uncertain or unavailable due to provider, quota or model issues. Image assessment is not a confirmed diagnosis. Public browser automation was limited to Chromium smoke checks, not every advanced feature. Vision datasets require separate provenance/licensing review.

## Installation
See README.md for local setup and environment-variable instructions.

## Deployment
The frontend is deployed on Vercel and the backend on Render. `VITE_API_URL` must point to the public `/api` base. Render `CORS_ORIGIN` must contain the exact Vercel origin. Backend secrets belong only to Render environment settings.

## Future scope
Native push-notification delivery, larger-scale data backup/restore, expanded datasets, model/provider fallback, offline-first synchronization and further accessibility validation.
