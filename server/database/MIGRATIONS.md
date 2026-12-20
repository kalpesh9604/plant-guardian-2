# Database migrations

The server applies pending SQLite migrations during startup, after creating the
legacy base tables. Each migration runs in a SQLite transaction and is recorded
in `schema_migrations`, so restarting the server does not reapply it.

Before upgrading an existing deployment, take a database backup using the
deployment's supported backup procedure. Migration `001_plant_memory` is
additive: it preserves existing plant, care, reminder, recommendation, and chat
rows; it adds an `active` default status to existing plants and creates indexed
tables for photos and typed memory events.

Migration `002_r1_foundations` adds purpose-specific AI consent and consent
history, plus owner- and plant-scoped analysis lineage. New tables reference
existing user, plant, and memory-event identities with cascading deletion;
existing plant and care data is not rewritten. AI consent defaults to disabled.

Migration `003_chat_lineage` adds traceability for successful Gemini chat turns
using hashes, message IDs, model/prompt versions, and limitations; it does not
copy message or plant-note text into the lineage row. Chat lineage is scoped to
the owning user and conversation and is removed when its conversation or
account is deleted.

Migration `004_propagation_records` adds an owner-scoped parent/child
propagation record with method, start date, recorded result, optional outcome
date, and notes. Composite foreign keys enforce that both plants belong to the
record owner. Deleting a parent preserves the child's propagation record and
the parent's saved name; deleting the child or account cascades its records.
The relationship is also represented in the existing memory timeline. This
migration does not add success-rate predictions or modify existing plant rows.

Migration `005_soil_samples` adds owner- and plant-scoped soil sample records
with sample time, optional medium, texture, drainage, pH, pH basis and method,
and notes. pH is range-checked and cannot be stored without a measured-or-
estimated basis. Samples are user-reported; this migration adds no laboratory
integration or interpretation and does not modify existing plant rows. The
records are included in account export and the plant memory timeline.

Future schema changes should be added as a new numbered module under
`server/database/migrations/` and registered in `server/database/migrate.js`.
Never edit a migration that has already been applied to a persistent database.

Migration `006_care_scenarios` adds owner-scoped hypothetical care plans. It leaves existing records unchanged and is included in account export.
