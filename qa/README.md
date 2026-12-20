# Browser regression tests

The suite uses Playwright and Chromium. It launches a separate Vite server and an
Express harness on loopback ports 5189 and 5119. The harness mounts the existing
application routes with an in-memory SQLite database and a deterministic Gemini
substitute. Every test receives a unique synthetic account. The database exists
only for the harness process and is never the application database.

## Windows PowerShell

From the project root, install the existing dependencies if needed.

```powershell
npm install
npm --prefix server install
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.cache\ms-playwright"
npx playwright install chromium
npm run test:browser
```

Run a subset or a headed session with the same runner.

```powershell
npm run test:browser -- --grep "Digital Twin"
npm run test:browser -- --headed
```

The runner creates a unique directory under `qa-results` for each run. Open
its `html/index.html` for the report. `results.json` contains machine-readable
results. Browser console messages are attached to each test. Failures include
screenshots and traces under `artifacts`. The report test also generates a
synthetic botanical report PDF. Browser installation and reports are ignored by
Git. Existing report directories are preserved.

Existing backend checks remain available with `npm --prefix server test`.
Run frontend lint with `npm run lint`.

## Optional live Gemini connectivity check

The browser suite always uses mocks. A separate command can send one fixed,
non-user prompt to Google. It requires an already configured
`GEMINI_API_KEY` in the process environment and explicit consent through
`PLANT_QA_REAL_GEMINI_CONSENT=YES`. Without both, it skips. It may incur
provider usage. Do not put keys in commands, source files or reports.

```powershell
$env:PLANT_QA_REAL_GEMINI_CONSENT = "YES"
npm run test:gemini:live
Remove-Item Env:PLANT_QA_REAL_GEMINI_CONSENT
```

Only run this after authorizing that external request. The check prints a
pass/fail result without response text, credentials or provider error details.
The suite does not exercise a live model, production services, real user data,
native printing dialogs, or other browsers.
