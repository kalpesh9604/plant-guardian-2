# Plant Guardian 2.0

Plant Guardian is a software-only plant-care management application. It stores plant profiles, manual care records, reminders, rule-based health assessments, and AI assistant conversations in SQLite. Optional Gemini integrations support text chat and uploaded plant-photo assessment.

## Project goals

- Keep plant profiles and care history in one place.
- Help users plan watering and other care tasks.
- Provide understandable, rule-based symptom and care guidance.
- Offer optional visual assessment while communicating uncertainty.
- Keep all plant data associated with the authenticated account.

No physical sensors, pumps, relays, or IoT hardware are required or controlled.

## Technology

- Frontend: React, Vite, JavaScript, CSS, Lucide React, Recharts
- Backend: Node.js, Express, JWT, bcryptjs, Multer
- Database: SQLite via better-sqlite3
- Optional image assessment: Google Gemini API via `@google/genai`

## Architecture

```text
React browser app
   | API requests to the configured backend
   v
Express REST API (default port 5000)
   | JWT-authenticated, user-scoped SQL
   v
SQLite database (server/database/plantguardian.db)

Image assessment: browser -> Multer memory upload -> server-side Gemini API
```

The Gemini key is read only by the backend. The database is initialized automatically when the server starts; existing database files and records are retained.

## Windows PowerShell setup

Use two PowerShell terminals from the project directory.

### 1. Install frontend dependencies

```powershell
cd C:\Projects\plant-guardian-git
npm.cmd install
```

### 2. Configure and install the backend

```powershell
cd C:\Projects\plant-guardian-git\server
npm.cmd install
Copy-Item .env.example .env
```

Edit `server\.env` and set a private random `JWT_SECRET` of at least 32 characters. To enable photo assessment and chat, set a valid Google AI Studio `GEMINI_API_KEY`. The default model for both is `gemini-3.1-flash-lite`, which supports image input according to the [official model reference](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite). Override them with `GEMINI_IMAGE_MODEL` or `GEMINI_CHAT_MODEL` if needed. Never commit or share `.env`.

### 3. Start the backend

In the first terminal:

```powershell
cd C:\Projects\plant-guardian-git\server
npm.cmd run dev
```

The server listens on port 5000 by default. Override with `PORT` if needed. `CORS_ORIGIN` is a comma-separated list of allowed origins for deployments that access the API directly.

### 4. Start the frontend

In a second terminal:

```powershell
cd C:\Projects\plant-guardian-git
npm.cmd run dev
```

Open `http://localhost:5173`. By default, the frontend connects to `http://localhost:5000/api` in development and `https://plant-guardian-2.onrender.com/api` in production. Override either with `VITE_API_URL`; the Android app requires this variable to be set before building.

## Web deployment (Vercel + Render)

The frontend and API are separate services. The repository includes a Render Blueprint in `render.yaml` for the Express API. It uses `server` as the service root, runs `npm ci` and `npm start`, checks `/api/health`, and mounts a 1 GB persistent disk at `/var/data`. The disk configuration uses Render's paid Starter service plan; review Render's current pricing before creating the service.

### Deploy the API to Render

1. In Render, create a Blueprint instance from this GitHub repository and review the service and disk before confirming creation.
2. The Blueprint generates `JWT_SECRET` and sets `PLANT_GUARDIAN_DB_PATH` to `/var/data/plantguardian.db`. Render supplies `PORT`.
3. After the frontend has a Vercel URL, set the Render `CORS_ORIGIN` environment variable to that exact origin, such as `https://your-project.vercel.app` (no path or trailing slash), then redeploy the API. The Render Blueprint leaves this value for you to set because the correct Vercel URL is deployment-specific.
4. To enable Gemini features, add `GEMINI_API_KEY` as a secret environment variable in Render. Do not put it in this repository or in a `VITE_` variable.

The persistent disk keeps the SQLite database across service restarts and deploys, but it is not a backup. Keep one API instance when using SQLite and arrange separate backups for important data. The existing local database is not uploaded or copied by deployment; it remains untouched on this computer.

### Deploy the frontend to Vercel

1. Import the same GitHub repository into Vercel and set the project root to the repository root (`.`).
2. Use `npm run build` as the build command and `dist` as the output directory.
3. Add the build-time environment variable `VITE_API_URL` with `https://plant-guardian-2.onrender.com/api`, then deploy.
4. Copy the Vercel production origin into Render's `CORS_ORIGIN` setting as described above.

The Vercel URL serves the website; the Render URL serves the API. Verify the API at `/api/health`, then test registration, login, and plant data through the Vercel website. A deployment is not complete until both services are live and those checks pass.

## Android app (Capacitor)

The Android application wraps the existing React/Vite frontend; it does not replace the Express API or bundle Gemini credentials. The app ID is `com.plantguardian.app`.

### Configure the production API

The Android app must reach a running backend over HTTPS. Copy `.env.production.example` to `.env.production` and set `VITE_API_URL` to the public API base URL, including `/api`:

```powershell
Copy-Item .env.production.example .env.production
```

The example file is preconfigured for the existing Render API. Do not use `localhost` or a private LAN address in a build intended for users outside that network. If the backend has an explicit `CORS_ORIGIN` setting, include `https://localhost` to allow the Capacitor Android WebView origin. Keep Gemini and JWT secrets only in the backend environment.

### Generate and open the Android project

Install Android Studio and its Android SDK, plus JDK 17. Set `JAVA_HOME` to the JDK root directory (not its `bin` subdirectory). From the project directory:

```powershell
npm.cmd install
npx.cmd cap add android
npx.cmd @capacitor/assets generate --android --iconBackgroundColor "#173b2d" --splashBackgroundColor "#173b2d"
npm.cmd run cap:sync
npx.cmd cap open android
```

`cap add android` is only needed once. Rebuild the React bundle and synchronize it into Android after frontend or native plugin changes with `npm.cmd run cap:sync`. Capacitor's Camera plugin provides the camera/gallery picker; Android local notifications are scheduled for pending reminders after notification permission is granted. These are local notifications, not remote push notifications.

The app requests camera access only when the camera is selected. Gallery selection uses Android's system picker and does not request broad storage access. Android notification permission is requested when a reminder is created.

### Build a debug APK

With the Android SDK and compatible JDK installed and configured:

```powershell
npm.cmd run android:apk
```

The debug APK is written to `android\app\build\outputs\apk\debug\app-debug.apk`. Open the project in Android Studio to run it on an emulator or connected device. The APK and Android build outputs are ignored by Git.

## Application modules

### Authentication

Registration and login use bcrypt password hashes and one-day JWTs. The browser stores the token and signed-in profile in local storage. Logout clears the local session; invalid/expired tokens also clear it.

### Plants

Users can create, view, edit, and delete plant profiles containing name, species, location, sunlight preference, watering interval, and notes. Plant IDs are always scoped to the signed-in user in database operations.

### Care records and plant memory

Watering, fertilizing, pruning, repotting, and general observations are manually recorded. Watering updates the plant's last-watered timestamp in the same SQLite transaction. Each plant has an active or archived status and a persistent profile that combines its care history with chronological observations, growth milestones, health assessments, diagnoses, treatments, outcomes, private photos, and owner-reported propagation records. Propagation links use an optional owner-scoped parent plant and a child plant; recorded success or failure is an owner-reported outcome, not a method success estimate.

Memory records distinguish user reports, rule-based assessments, and AI-generated assessments. Rule-based health scores are not diagnoses; possible diagnoses remain explicitly labeled as AI-generated assessments with no confidence score unless a real score is supplied. Treatment outcomes are user-reported and do not establish that a treatment caused a change. Timeline filters and keyset pagination operate on saved records only.

The Soil journal stores owner-reported sample dates, growing medium, texture, drainage notes, optional pH with an explicit measured-or-estimated basis and method, and notes. Samples are private, owner-scoped records that appear in the plant timeline and account export. Missing details remain unknown; the application does not infer soil properties, validate a lab result, or provide soil-health interpretation.

The plant profile presents empty states when records do not exist. Growth entries can optionally include a user-reported lifecycle stage and observed date/time; observations can be tagged with a context such as leaf movement, light response, or root-zone inspection. Root-zone entries can include owner-reported root visibility, notes, optional container dimensions, and an optional private photo. Photos are not sent to an AI provider by this workflow; descriptions are not automated image-quality assessments or root-health diagnoses. These records are stored on the existing plant-memory timeline and are not interpreted as predictions or circadian findings. Memory insights include their evidence and are generated only from supporting history, including an explicit caveat when an improvement was recorded after treatment.

Environmental observations can optionally record air temperature, relative humidity, light intensity, soil moisture/pH, or water pH/conductivity. Each reading retains its entered unit, an explicit measured-or-estimated basis, optional method, timestamp, and user-reported provenance. The application does not read sensors, convert units, or independently verify measurement accuracy.

### Reminders

Create, list, complete, and delete plant reminders. Each reminder belongs to both a plant and its owner; mutations are restricted to the authenticated user. Overdue status is derived from its due date.

### Dashboard

Statistics, recent activities, watering history, and health summaries are queried from the database. The seven-day watering chart is based on actual saved watering records. Health scores are estimates from the local rule-based assessment, not measured plant states.

### Plant intelligence

The symptom assessment evaluates selected signs against explicit rules and returns a health score and recommendations. Its result is labeled as rule-based; it is not presented as a trained machine-learning model.

Photo assessment accepts JPG, PNG, and WEBP files up to 5 MB. Images are held in memory by Multer and sent to Gemini from the backend. The AI Plant Doctor includes the selected symptoms, plant profile, up to 20 recent memory records, up to 8 care records, and up to 2 newest saved reference photos in the request. Successful assessments and their source images are saved to the owner's private plant memory as AI-generated assessments; model confidence remains uncalibrated and is not stored as verified confidence. The UI discloses what information is sent to Google Gemini. Its report presents uncertain identification, possible causes with evidence, cautious next steps, precautions, and limitations; it is not a confirmed diagnosis or proof that care caused a change. If Gemini is unavailable, rule-based symptom analysis remains available and is labeled separately.

Gemini photo assessment and chat are disabled until the user enables their separate, purpose-specific consent in Settings. Consent disclosure, provider data categories, and revocation history are available there; revocation blocks subsequent provider requests but cannot recall prior transmissions.

The AI Assistant stores chat sessions and messages per authenticated user. A chat can optionally include one of that user's plants and its recent care records as context. Conversation history is retained in SQLite until the user deletes the conversation or account. Gemini remains a server-side dependency; if it is unconfigured or unavailable, the application reports an error instead of fabricating a response.

## Database schema

The server creates the legacy tables if they do not already exist and applies pending versioned migrations in a SQLite transaction. Applied versions are tracked in `schema_migrations`; the migration guide is in [`server/database/MIGRATIONS.md`](server/database/MIGRATIONS.md). Migrations `001_plant_memory` through `005_soil_samples` are additive and preserve existing plant and care records.

- `users`: account name, unique email, bcrypt password hash
- `plants`: owner, plant profile, active/archived status, care interval, last watering
- `care_logs`: owner, plant, activity, observation, notes, timestamp
- `reminders`: owner, plant, task, due date, completion status
- `ai_recommendations`: saved rule-based recommendations
- `ai_chat_sessions`: user-owned assistant conversations and optional plant context
- `ai_chat_messages`: user/assistant messages attached to a conversation
- `plant_memory_events`: typed, source-attributed history with optional confidence and event relationships
- `plant_photos`: private image BLOBs scoped to a plant and its owner
- `user_privacy_consents`, `privacy_consent_history`: purpose-specific Gemini controls and an auditable change log
- `analysis_lineage`: owner/plant-scoped input references, model/rule versions, outputs, and limitations
- `plant_soil_samples`: owner- and plant-scoped user-reported soil sample history
- `ai_chat_lineage`: owner/conversation-scoped Gemini chat provenance linked to saved message IDs
- `schema_migrations`: applied migration versions

Migrations `001_plant_memory` through `005_soil_samples` are additive, apply
transactionally at startup, and retain existing plant and care data. The R1
tables cascade with account/plant deletion. Take a deployment-supported
database backup before applying schema changes to a production database.
SQLite database and journal files remain excluded from source control; retain
backups separately if the data is important.

Server-generated memory timestamps are normalized to UTC before SQLite storage;
the browser can display them in device-local time or UTC. Environmental
observations can record a type, entered unit, optional method, and an explicit
measured-or-estimated basis. These remain user-reported values; the application
does not convert units or independently verify physical measurements.

## REST API

All application API routes except health and authentication require `Authorization: Bearer <JWT>`. The informational root `GET /` and `GET /api/health` endpoints are public.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` | Informational API status |
| `GET` | `/api/health` | API and database health |
| `POST` | `/api/auth/register` | Create an account |
| `POST` | `/api/auth/login` | Authenticate and obtain a JWT |
| `GET`, `POST` | `/api/plants` | List or create plants |
| `GET`, `PUT`, `DELETE` | `/api/plants/:id` | Read, update, or delete an owned plant |
| `POST`, `GET` | `/api/care/:plantId` | Record or retrieve care history |
| `GET` | `/api/dashboard/stats` | User-specific counts, history, and assessments |
| `GET` | `/api/memory/insights` | Evidence-backed insights for active plants |
| `GET` | `/api/memory/plants/:plantId/profile` | Plant digital profile, latest recorded condition, and insights |
| `GET` | `/api/memory/plants/:plantId/events` | Unified chronological history (`category`, `limit`, and opaque `cursor` query parameters) |
| `POST` | `/api/memory/plants/:plantId/events` | Record an observation, growth/environment note, or performed treatment/outcome |
| `GET`, `POST` | `/api/memory/plants/:plantId/photos` | List or privately store a JPG, PNG, or WEBP photo (`image` field, max 5 MB) |
| `GET` | `/api/memory/plants/:plantId/photos/:photoId/content` | Retrieve an owner's saved image |
| `POST` | `/api/memory/plants/:plantId/root-zone-observations` | Record a user-reported root-zone observation with an optional private photo |
| `GET`, `POST` | `/api/reminders` | List or create reminders |
| `PATCH` | `/api/reminders/:id/complete` | Complete an owned reminder |
| `DELETE` | `/api/reminders/:id` | Delete an owned reminder |
| `POST` | `/api/ai/:plantId/analyze` | Rule-based symptom assessment |
| `GET` | `/api/ai/:plantId/recommendations` | Read saved recommendations |
| `POST` | `/api/ai/:plantId/image-analysis` | Multipart Gemini photo assessment (`image` field) |
| `POST` | `/api/ai/:plantId/doctor` | Alias for the multipart Gemini photo-assessment endpoint |
| `GET`, `POST` | `/api/ai/chat/sessions` | List or create an assistant conversation |
| `GET`, `POST` | `/api/ai/chat/sessions/:id/messages` | Read history or send a Gemini chat message |
| `DELETE` | `/api/ai/chat/sessions/:id` | Delete a conversation and its messages |
| `GET` | `/api/privacy/consents` | Read purpose-specific Google Gemini consent and change history |
| `PUT` | `/api/privacy/consents/:purpose` | Enable or revoke `gemini_chat` or `gemini_image` consent |
| `GET` | `/api/privacy/export` | Download authenticated account data, including photo bytes |
| `DELETE` | `/api/privacy/account` | Permanently delete the account after password and email confirmation |
| `GET` | `/api/lineage?plantId=&limit=` | List an owner's plant-analysis provenance records |
| `GET` | `/api/lineage/:runId` | Read one owner-scoped analysis provenance record |
| `POST` | `/api/lineage/:runId/replay` | Recompute a supported rule-based assessment from its saved inputs |
| `GET` | `/api/lineage/chat?limit=` | List an owner's AI chat-turn provenance records |
| `GET` | `/api/lineage/chat/:runId` | Read one owner-scoped AI chat-turn provenance record |
| `GET` | `/api/data-quality` | Read-only review findings for the authenticated user's saved plant records |
| `GET`, `POST` | `/api/propagation/plants/:plantId` | Read or record propagation involving an owner's plant; POST uses the path plant as the child |
| `PATCH` | `/api/propagation/:recordId` | Update the recorded result or notes for an owned propagation record |
| `GET`, `POST` | `/api/soil/plants/:plantId` | Read or record owner-reported soil samples for a plant |
| `DELETE` | `/api/soil/:sampleId` | Delete an owned soil sample |

R1 and R2 API request/response contracts are documented in
[`server/openapi.yaml`](server/openapi.yaml). JSON errors use a stable `code`,
human-readable `message`, and (when request observability middleware is
present) `requestId`. Gemini chat and photo assessment return
`428 AI_CONSENT_REQUIRED` until the corresponding purpose-specific consent is
enabled. Revocation blocks subsequent provider requests; it cannot retract
information already sent. Account deletion cascades the account's consent,
lineage, plant, memory, photo, and chat data.

## Validation and tests

From the project directory:

```powershell
npm.cmd run build
npm.cmd run lint
```

From `server`:

```powershell
node --test
```

The health endpoint can be checked at `http://localhost:5000/api/health`.

## Security notes

- Keep `server/.env` private; `server/.gitignore` excludes it.
- If an API key has been exposed, revoke it in Google AI Studio and replace it in `.env`.
- Use a unique random JWT secret. Replacing the secret invalidates existing sessions.
- Use HTTPS and a restrictive `CORS_ORIGIN` list when deploying.
- Set API quotas and billing limits with the Gemini provider.

## Limitations and future scope

- Gemini availability, quota, network access, and account eligibility are external dependencies. Provider errors are surfaced to the user; no AI result is fabricated.
- Care suggestions rely on saved information and user-selected symptoms. They do not replace expert horticultural diagnosis.
- Reminders are stored in the backend and displayed in-app. Capacitor Android builds can schedule OS local notifications; there is no remote push or email delivery.
- Plant health scores are heuristic, not laboratory or sensor measurements.
- Data-quality findings are conservative review prompts. Current checks flag
  missing species, unrecorded/stale observations (90-day threshold), invalid
  care intervals, negative growth measurements, incomplete measurement
  metadata, possible duplicate events/plants, same-time differing measurements,
  inconsistent unit labels, certain broken owner/plant references, and
  generated assessments without a linked lineage record. They do not convert
  units, apply comprehensive domain ranges, resolve semantic contradictions,
  reconstruct missing provenance, or modify records.
- Analysis lineage records support traceability. Mutable external model
  behavior prevents exact replay of Gemini assessments.
- A production deployment should add database backup procedures, account recovery, stronger operational monitoring, and integration tests against an isolated test database.

## Project conclusion

Plant Guardian provides a database-backed workflow for plant profiles, care tracking, reminders, and transparent plant-care guidance, with optional backend-only Gemini image assessment. Its operation does not depend on hardware.

## Plant Intelligence

See [Plant Intelligence workspace](PLANT_INTELLIGENCE_GUIDE.md) for the new views, evidence limits and verification instructions.
