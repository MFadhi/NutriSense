# NutriSense Phase 7 initial repository audit

The current branch builds and the existing automated backend suite passes. The production release should stay on hold until the critical configuration and laboratory privacy issues are addressed and the ownership and inventory concurrency checks pass. This audit covers the React routes and shared state, Flask blueprints and services, SQLAlchemy models, Alembic history, tests, build configuration and deployment documentation. The baseline is commit `522a6d8` plus the existing local nutrition changes.

## Baseline verification

| Check | Result |
| --- | --- |
| Backend pytest suite | 131 passed in 15.41 seconds using the in-memory SQLite test database |
| Vite production build | Passed in 2.13 seconds. The single HTML artifact measured 951.25 kB, or 269.15 kB gzip. |
| Git whitespace check | Passed |
| Migration history review | One linear revision chain in source. Fresh upgrade and schema comparison against disposable MySQL 8 are pending. |
| Browser journeys and responsive verification | Pending. No frontend test or browser automation scripts are configured in package.json. |
| Dependency advisories and production startup | Pending. Installed dependencies and the Vite lockfile were used for the baseline. |

## Feature audit

The evidence column identifies existing implementation and backend test coverage. Browser behavior, clinical validation and production database behavior require their own verification.

| Module | Existing implementation and evidence | Gaps and priority |
| --- | --- | --- |
| Registration and authentication | Registration, login and refresh use Werkzeug password hashing and JWT expiration. Auth tests cover core flows. | **Critical** production accepts development signing secrets. **High** no auth rate limits or server-side refresh revocation. The app persists tokens in localStorage through shared auth state despite the token-store comments. Payload type and concurrent duplicate handling need tests. |
| Profile and nutrition targets | Authenticated profile read/update, Settings and target calculation. Target tests cover calculations and incomplete profiles. | **Medium** Settings reconstructs a birth date from age and fetches the daily dashboard for targets. Verify goal persistence, field names, error handling and the new-account browser journey. |
| Indian food catalog and search | Seed data, aliases, detail endpoints, custom foods, compatibility and paginated search. Seed, search and food API tests exist. | **High** the food-log create endpoint looks up a supplied food ID without checking private custom-food ownership. **Medium** search ranking and serialization need query-count measurement as the catalog grows. Search fallbacks can make an outage look like a successful sample search. |
| Food diary and nutrition tracking | Date-scoped CRUD, portion calculation, local midnight rollover and immediate UI update after create. Existing two-user tests cover log edits and deletes. | **High** verify private food references at every write entry point. **Medium** malformed numeric and ID handling, custom portion display, failed requests, and browser reload and rollover need targeted checks. |
| Dashboard and analytics | Daily and weekly authenticated endpoints and chart UI. Dashboard and nutrition tests cover backend totals. | **Medium** signed-in failures can be presented as sample data. Weekly series has demo fallback, the weather summary defaults to Pune, and account/date transition behavior needs browser verification. Measure aggregation and payload sizes. |
| Water intake | Dated water logs, ownership tests, and daily UI rollover using the same local date as the diary. | **Medium** the reset button updates client totals while signed-in entries remain saved. Verify the intended reset behavior, repeat submissions and dashboard reload. |
| Lab upload and OCR | Authenticated multipart upload after consent, generated storage filename, request size cap, editable OCR draft and a tested PDF text path. | **Critical** original health files persist as plaintext and result encryption can use a public fallback key. **High** extension-only validation and unbounded retention. Image OCR requires Tesseract, scanned PDF extraction is unavailable, and malformed content and processing failures need regression coverage. |
| Lab history, consent and deletion | Owner-filtered report and result reads, history, deletion and a separate result confirmation request. | **High** result creation accepts a client-supplied report reference without checking report ownership. Verify report deletion does not affect another owner, withdrawal consequences, numeric input validation and file cleanup on failed transactions. |
| Lab food recommendations | JSON rule and reference data, classification, diet and allergy checks, explanations, disclaimers and rule-engine tests. | **High** independent clinical validation is required before real health use. Verify invalid values and units, conflict resolution, allergen priority and deterministic latest-result selection. |
| Weather and hydration | Coordinate-based weather lookup, short timeout, database cache, stale fallback, city selector and climate tag ranking. Weather API tests cover cache use and fallback handling. | **Medium** verify coordinate bounds and simultaneous cache misses. The dashboard still uses a default-city request and static metrics. Browser location permission and field accuracy remain unverified. |
| Daily and weekly meal planner | Generation, nutrition and portions, preferences, rule-based hints and backend tests. | **High** verify that profile and planner allergy restrictions are additive across generation and replacement. **Medium** measure repeated candidate queries and guard against sample-looking fallback data on failures. |
| Meal replacement and saved plans | Replacement API, saved-plan management, active plan selection and owner-filtered lookups. Tests cover generation and saved-plan access. | **Medium** submitted plan structure and nutrition totals need validation. Verify replacement-to-save consistency and concurrent activation. |
| Pantry and expiry | Authenticated CRUD and consumption, expiry views and summary counts. Pantry and combined Phase 6 tests exist. | **High** audit concurrent inventory edits and non-finite quantities. **Medium** expiry, batch matching and date semantics need cross-module checks. Summary loads active rows into Python. |
| Pantry recipe recommendations | Ingredient quantity matching, missing items, expiry logic, diet and allergy filters, and grocery integration. | **High** verify unit and allergy matching across batches. **Medium** recommendation queries load the catalog and can query favorites and ingredients per recipe. Confirm on MySQL and measure query counts. |
| Lab recipe recommendations | Reads stored results, suppresses conflicting tags, includes explanations and provides an empty state without lab data. | **High** validate clinical assumptions, allergy coverage and confirmation lifecycle. **Medium** loads result history and the recipe catalog to select matches. |
| Favorite recipes | User-scoped list and toggle, backed by a user/recipe uniqueness constraint. | **Medium** toggle can race under repeated or concurrent submissions. Verify account isolation and browser filtering. |
| Smart grocery list | Manual, batch, recipe and meal-plan inputs. Phase 6 integration tests cover grocery generation and pantry subtraction. | **High** verify imported IDs, unit compatibility and partial purchase semantics. **Medium** test failed remote mutations and prevent silent local divergence. |
| Grocery-to-pantry synchronization | Purchase API writes grocery state, pantry change and a purchase transaction together. Existing tests cover serial duplicates and rollback. | **High** read-then-write purchase flow has no row lock or durable per-purchase idempotency guard. Incompatible units are added numerically, and correction applies an unconverted delta and clamps stock to 0.1. Verify concurrent requests, batch selection, correction, rollback and inventory preservation on deletion against MySQL. |

## Prioritized cross-cutting findings

1. **Critical · Production configuration.** Require strong distinct signing secrets, a valid laboratory key, explicit database configuration and an exact origin allowlist. Unknown environment names currently select development settings. Production validation only checks the Open Food Facts user agent. Existing development-encrypted values need a migration and key handling plan before enforcing a new key.
2. **Critical · Laboratory privacy.** Keep original uploads out of persistent demo storage. Validate actual PDF and image formats before parsing, constrain OCR work and make file cleanup deterministic. Restrict the public demo to synthetic reports until retention, encryption and operational controls are verified.
3. **High · Ownership and authentication.** Enforce ownership on foreign-key references as well as record lookups. Add two-account coverage for profiles, logs, water, reports, plans, pantry, grocery and favorites. Add credential endpoint rate limits, strengthen logout and token lifecycle, and clear sensitive browser state on account changes.
4. **High · Inventory and data integrity.** Define idempotency and concurrent locking, enforce unit dimensions and finite quantities, preserve purchase history across corrections, and verify transactional behavior with MySQL. Inspect existing production data only through an authorized read-only process before adding constraints. No live database was inspected during this audit.
5. **High · Error handling.** Recipe preparation, grocery generation and pantry synchronization can return exception text to clients. JWT and API error envelopes vary. Verify safe logging, secure headers, content limits and bounded requests in production configuration. Two DELETE routes resolve to different URLs for the similarly named data-removal operations, and their documented semantics need reconciliation.
6. **Medium · UI and accessibility.** The shared modal handles Escape but lacks dialog semantics and focus management. Audit labels, keyboard interaction, chart readability, mobile overflow, and error and empty states before changing established layouts. Signed-in screens should make data failures visible, and lab results should stay out of browser persistence.
7. **Medium · Performance.** Every main route loads eagerly and Vite inlines the application into one HTML file. Establish route-level build measurements before splitting. Profile recipe favorites and ingredient queries, meal generation, dashboard aggregation, and list endpoints that currently materialize all rows.
8. **Medium · Deployment and monitoring.** Gunicorn and a health endpoint exist. Render routing, validated frontend API URL, startup configuration, database TLS and pooling, production headers, safe logging and dependency advisory checks still need verification. The backend requirements file uses open-ended minimum versions.
9. **Low · Repository cleanup.** Review unused auth and service modules, temporary tracked editor files, and the untracked upload directory. Confirm use before removal. Local environment files are ignored, and uploaded documents should also be excluded from Git without copying or exposing their contents.

## Execution order

1. Save a checkpoint with the existing nutrition work, excluding local configuration and user uploads, before changing application code.
2. Harden production configuration and authentication, add ownership tests, and close the lab and custom-food reference gaps.
3. Secure lab processing and document retention and encryption migration. Verify uploads with synthetic files.
4. Harden inventory transactions and verify schema upgrades and concurrency against disposable MySQL 8.
5. Verify diet and allergen behavior, complete browser journeys and accessibility checks, and measure bundle and query improvements.
6. Prepare the Render configuration, update project documentation and run the final production and regression checks.

Deployment readiness remains blocked by the critical and high-priority findings. The passing SQLite suite and frontend build establish a baseline for subsequent changes.
