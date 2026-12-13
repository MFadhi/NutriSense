# NutriLens Backend

Flask REST API backend for the NutriLens diet-tracking app.

## Stack
- **Flask 3** + Flask-SQLAlchemy + Flask-Migrate + Flask-JWT-Extended + Flask-CORS + Flask-Limiter
- **PostgreSQL** via Psycopg 3 (legacy MySQL also supported) / **SQLite** for local dev & tests
- **Python 3.11+**

## Quick Start

```bash
# 1. Create venv
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate

# 2. Install deps
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env
# Edit .env with your DB credentials

# 4. Apply the existing migrations to an empty database
flask db upgrade

# 5. Seed foods
flask seed-foods

# 6. Run dev server
flask run
```

## PostgreSQL and Supabase

Run commands from backend with the virtual environment active. For a local
PostgreSQL server, run `createdb nutrisense` and set
`DATABASE_URL=postgresql:///nutrisense` in .env. For SQLite, keep the SQLite URL.

For Supabase, use a new project and copy the **session pooler** URI from
Connect into the backend DATABASE_URL. Use the actual pooler username, URL-encode
the password and enable TLS with `?sslmode=require`. Keep credentials out of Vite
and Git. Disable the Supabase Data API for this dedicated database if unused
so clients cannot bypass Flask permissions. The backend uses SQL directly.

Run `flask --app app db upgrade` then `flask --app app seed-foods` once.
This creates the schema and sample catalogue only. Existing accounts, logs,
encrypted lab values and uploaded files require separate migration. Preserve
the original LAB_ENCRYPTION_KEY for any encrypted records.

Run `python -m pytest -q` for SQLite. For PostgreSQL tests, set
TEST_DATABASE_URL to a separate disposable database. The fixtures drop tables
after every test. Never use a database containing real data.

## Running with Docker (legacy MySQL)

```bash
docker-compose up -d          # start MySQL
cp .env.example .env          # configure MySQL URL
flask db upgrade
flask seed-foods
flask run
```

## Tests

```bash
pytest -v
```

## Phase 4: Laboratory Management, Rule Engine & Weather Integration

### 1. Data Security & Encryption
- All laboratory parameter values are encrypted at rest with **AES-256-GCM**.
- Key loaded via `LAB_ENCRYPTION_KEY` environment variable (32-byte base64 string).
- Explicit user consent required prior to storing any clinical records (`/api/v1/lab/consent`).

### 2. Supported Laboratory Parameters
1. Fasting Blood Glucose (`mg/dL`)
2. HbA1c (`%`)
3. LDL Cholesterol (`mg/dL`)
4. HDL Cholesterol (`mg/dL`)
5. Triglycerides (`mg/dL`)
6. Haemoglobin (`g/dL`)
7. Vitamin D (25-OH) (`ng/mL`)
8. Vitamin B12 (`pg/mL`)

### 3. Rule Engine
Configured via JSON files in `app/rules/`:
- `lab_reference_ranges.json`: Reference boundaries, standard units, alternative unit conversion factors.
- `lab_nutrition_rules.json`: Explainable dietary recommendations mapped to Indian food database tags and categories, respecting dietary preferences (veg/vegan/nonveg) and excluding allergens.

### 4. OCR Extraction
- Modular OCR service in `app/services/ocr_service.py` using `pypdf` and `pytesseract`.
- Install the Tesseract executable on the backend host and make it available on `PATH` for PNG and JPEG OCR. PDF extraction reads selectable text.
- Extracted values returned as **editable drafts** with confidence scoring. Values are never saved automatically without explicit user confirmation.

### 5. Weather Integration
- Open-Meteo API integration with 30-minute database caching (`WeatherCache`).
- Weather-aware hydration guidance with temperature/humidity adjustments.
- Climate-tailored food recommendations (cooling, hydrating, warming foods).

### 6. Phase 4 API Endpoints
- `GET, POST, DELETE /api/v1/lab/consent`
- `POST /api/v1/lab/reports/upload` (multipart/form-data)
- `GET, DELETE /api/v1/lab/reports`, `GET /api/v1/lab/reports/<id>`
- `GET, POST /api/v1/lab/results`
- `GET /api/v1/lab/results/history`
- `PATCH, DELETE /api/v1/lab/results/<id>`
- `GET /api/v1/lab/insights`
- `POST /api/v1/lab/insights/evaluate`
- `GET /api/v1/weather/current`
- `GET /api/v1/weather/recommendations`

## Project Structure

```
backend/
  app/
    __init__.py          # create_app factory
    config.py            # Config classes
    extensions.py        # db, migrate, jwt, cors
    errors.py            # error handlers
    cli.py               # flask seed-foods command
    models/              # SQLAlchemy models
    api/                 # Blueprint routes
    services/            # Business logic
    schemas/             # (reserved for Marshmallow schemas)
  migrations/            # Alembic migrations
  seed/                  # foods_seed.json
  tests/                 # pytest test suite
  docs/                  # API docs, schema SQL, frontend integration guide
```

## API Overview

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | /api/v1/auth/register | — | Create account |
| POST | /api/v1/auth/login | — | Login, get JWT tokens |
| POST | /api/v1/auth/refresh | Refresh token | New access token |
| GET | /api/v1/auth/me | ✓ | Current user + profile |
| PATCH | /api/v1/auth/me | ✓ | Update profile |
| DELETE | /api/v1/auth/me/data | ✓ | Delete logs & profile |
| GET | /api/v1/foods | optional | Search foods |
| GET | /api/v1/foods/categories | — | List categories |
| GET | /api/v1/foods/<id> | optional | Food detail |
| GET | /api/v1/foods/recent | ✓ | Recent logged foods |
| POST | /api/v1/foods/custom | ✓ | Create custom food |
| PATCH | /api/v1/foods/custom/<id> | ✓ | Update custom food |
| DELETE | /api/v1/foods/custom/<id> | ✓ | Delete custom food |
| POST | /api/v1/logs | ✓ | Log a food |
| GET | /api/v1/logs?date= | ✓ | Get logs for a date |
| PATCH | /api/v1/logs/<id> | ✓ | Update log entry |
| DELETE | /api/v1/logs/<id> | ✓ | Delete log entry |
| POST | /api/v1/water | ✓ | Log water intake |
| GET | /api/v1/water?date= | ✓ | Get water logs & glasses |
| DELETE | /api/v1/water/<id> | ✓ | Delete water log |
| GET | /api/v1/dashboard/daily?date= | ✓ | Daily summary & targets |
| GET | /api/v1/dashboard/weekly?end=&days= | ✓ | Weekly history (Recharts) |

See `docs/api.md` for full request/response schemas.

## MySQL Workbench Connection Steps

To manage the MySQL 8.0 database using MySQL Workbench:

1. **Start the MySQL container**:
   ```bash
   docker-compose up -d
   ```
2. **Open MySQL Workbench** and click the **`+`** icon next to *MySQL Connections*.
3. **Configure the connection settings**:
   - **Connection Name**: `NutriLens Local (Docker)`
   - **Hostname**: `127.0.0.1` (or `localhost`)
   - **Port**: `3306`
   - **Username**: `nutrilens` (or `root`)
   - **Password**: Click *Store in Keychain / Vault* and enter `nutrilens_password` (or `rootpassword` for root)
   - **Default Schema**: `nutrilens_db`
4. Click **Test Connection** to verify that MySQL 8.0 connects and responds.
5. Click **OK** to save and open the connection.
6. Open and execute `docs/sample_queries.sql` to test querying categories, foods, logs, and nutrient snapshots.

## Render Deployment Notes

NutriLens Backend includes production configuration and a `Procfile` for deploying as a Web Service on [Render](https://render.com):

1. **Build Command**: `pip install -r requirements.txt`
2. **Start Command**: `gunicorn "app:create_app()"` (also declared in `Procfile`)
3. **Health Check Path**: `/health` (or `/api/v1/health`)
4. **Environment Variables**:
   - `FLASK_ENV`: `production`
   - `SECRET_KEY`: Long random hexadecimal string
   - `JWT_SECRET_KEY`: Long random string
   - `DATABASE_URL`: PostgreSQL session pooler URI with TLS
   - `OFF_USER_AGENT`: Application name and real contact email
   - `LAB_ENCRYPTION_KEY`: Stable base64-encoded 32-byte key
   - `CORS_ORIGINS`: Your production frontend URL (e.g. `https://nutrilens.onrender.com`)

---

## Hosted MySQL & Aiven Notes

Hosted MySQL services like [Aiven for MySQL](https://aiven.io/mysql) enforce TLS/SSL encryption for all client connections:

1. Download the project's CA certificate file (`ca.pem`) from the Aiven console.
2. Store the certificate on the server/container and set the environment variable:
   ```bash
   DB_SSL_CA=/path/to/ca.pem
   ```
3. Set `DATABASE_URL` using the PyMySQL dialect:
   ```bash
   DATABASE_URL=mysql+pymysql://<user>:<password>@<host>:<port>/<dbname>
   ```
4. The application automatically injects `{"ssl": {"ca": DB_SSL_CA}}` into SQLAlchemy engine `connect_args` when `DB_SSL_CA` is set.
5. In production MySQL 8, character sets must be `utf8mb4` with collation `utf8mb4_unicode_ci` to properly support Indic scripts (Devanagari for Hindi and Kannada script) and emoji.

---

## Rate Limiting Architecture (Flask-Limiter)

NutriLens integrates `Flask-Limiter` to protect both backend resources and third-party upstream providers (Open Food Facts):
- **User-Aware Key Function**: Key function extracts authenticated user identity (`user:<id>`) via `get_jwt_identity()`, falling back to client IP address (`get_remote_address()`).
- **Endpoint Limits**: `/api/v1/barcodes/<code>` is limited to **30 requests per minute** per user to prevent Open Food Facts quota throttling.
- **Fail-Safe Error Handling**: When triggered, returns standardized JSON HTTP 429:
  ```json
  {
    "error": {
      "code": "rate_limit_exceeded",
      "message": "Rate limit exceeded. Please try again later.",
      "details": null
    }
  }
  ```
- **Test Isolation**: Rate limiting is automatically disabled during tests via `RATELIMIT_ENABLED = False` in `TestingConfig`.

---

## Verification Status

- **Backend Automated Tests**: All **155 unit and integration tests** run with `pytest` on an in-memory SQLite database (`sqlite://` with `StaticPool` and `check_same_thread=False`) passing cleanly in ~17 seconds (covering Phases 1–6, account profiles, meal planning, lab rules, weather, pantry/grocery sync, and recipe deductions).
- **Frontend Tests & Build**: Vitest suite (`npm test`) passes **2 test files (9 tests)** covering account session isolation and weather lookups; Vite production build (`npm run build`) compiles cleanly (`dist/index.html`, `947.83 kB`).
- **PostgreSQL Verification**: Verified migrations up to `37aac7315d2e`, auth login/me, and eager-loaded weekly meal-plan generation (`2.84s`, 10 queries) against hosted Supabase PostgreSQL (`psycopg` 3).
- **Seed Pipeline**: Tested locally via `flask seed-foods --file seed/foods_seed.json --reset` (137 foods seeded) followed by an idempotent re-run (137 updated, 0 duplicates created).
- **Recent Optimizations**:
  - Eliminated N+1 queries in `MealPlannerEngine` (`joinedload(Food.category)`, `selectinload(Food.portions)`, and per-engine eligible food pool caching) and `LabRuleEngine`.
  - Scoped recipe auto-seeding to `recipes_bp.before_request` instead of running on every app request.

---

## TODOs for Later Phases (Phase 3B+)

- [ ] **Phase 3B — Frontend Wiring**: Wire React dashboard, water tracker, and barcode scanner modal to Phase 3A backend APIs.
- [ ] **Phase 4 — OCR & Lab Reports**: Integrate OCR pipeline to extract blood markers (lipid profile, HbA1c, vitamin D) and map to dietary micronutrient targets.
- [ ] **Phase 4 — Context-Aware Recommendations**: Implement weather-aware hydration & meal suggestion service combining open-meteo API and user targets.
- [ ] **Phase 4 — Meal Planner & Recipe Suggestions**: Recipe generation engine matching pantry ingredients against user diet restrictions and nutrient targets.
- [ ] **Phase 5 — Full USDA / IFCT 2017 Bulk Importer**: Asynchronous celery worker to ingest complete IFCT 2017 tables with micronutrients (calcium, iron, folate).
- [ ] **Phase 5 — Image Hosting**: S3/Cloud Storage presigned URL integration for user-uploaded food photos.

---

## Phase 5: Personalized Meal Planner

### 1. Meal Planner Architecture
- **Rule-Based Recommendation Engine** (`app/services/meal_planner_service.py`):
  - Calorie and macro target distribution across 3 or 4 daily meals (breakfast, lunch, dinner, snack).
  - Strict allergy avoidance (filtering out milk, gluten, nuts, eggs, etc. based on profile).
  - Diet hierarchy filtering (`veg`, `vegan`, `eggetarian`, `nonveg`).
  - Household portion scaling with realistic gram estimates.
  - Multi-day variety to prevent meal repetition across Monday–Sunday.
- **Phase 4 Laboratory Integration**:
  - Confirmed lab test results (low haemoglobin, elevated glucose, low B12/vitamin D) boost relevant Indian food items (spinach, dals, oats, curd, paneer) and provide transparent educational reasoning.
- **Meal Swapping & Customization**:
  - Allows swapping any meal with 3 tailored alternatives in one click.
- **Saved Plans Management**:
  - Saved daily and weekly plans with complete nutritional and portion snapshots.

### 2. Phase 5 API Endpoints
- `GET, PUT /api/v1/meal-planner/preferences`
- `POST /api/v1/meal-planner/generate/daily`
- `POST /api/v1/meal-planner/generate/weekly`
- `POST /api/v1/meal-planner/replace-meal`
- `POST /api/v1/meal-planner/save`
- `GET /api/v1/meal-planner`
- `GET, DELETE /api/v1/meal-planner/<id>`
- `PUT /api/v1/meal-planner/<id>/active`

---

## Phase 6: Pantry Management, Recipe Recommendations & Automatic Grocery-to-Pantry Synchronization

### 1. Pantry Management
- Search and stock ingredients from database or custom kitchen ingredients.
- Quantity tracking with standard measurement units (`g`, `kg`, `ml`, `L`, `pcs`, `pack`, `bunch`, `jar`).
- Purchase dates, expiry dates, and storage notes.
- Expiry notifications: Dashboard cards tracking expiring soon (<= 3 days) and expired items with visual badges.
- Ingredient consumption: Deduct portions used or mark fully consumed.

### 2. Recipe Recommendations
- Pantry-matching algorithm computing available vs missing ingredients.
- Match percentage calculation and ready-to-cook filter.
- One-click missing ingredient export to smart grocery list.

### 3. Smart Grocery List & Automatic Pantry Synchronization
- Categorized and aisle-grouped shopping list.
- **Purchase Confirmation Interface**:
  - Modal prompts for confirmed purchased quantity, unit, purchase date, and expiry date.
  - Partial purchase support: records actual quantity bought.
- **Atomic Synchronization**:
  - Automatically increases existing pantry quantity or creates a new pantry entry within an atomic database transaction.
  - Unit conversion and quantity merging (e.g. 500 g + 2 kg -> 2.5 kg; 200 ml + 1 L -> 1.2 L).
  - Separate batch support when expiry dates differ.
  - Transaction rollback prevents partial or corrupted inventory updates.
  - Duplicate purchase prevention with transaction records (`PurchaseTransaction`).
  - Purchase correction endpoint (`PATCH /api/v1/grocery/<id>/purchase-correction`) for quantity adjustments without duplicate pantry increments.
  - Unpurchasing preserves pantry inventory independence.

### 4. Phase 6 API Endpoints
- `GET, POST /api/v1/pantry`
- `GET /api/v1/pantry/dashboard`
- `PATCH, DELETE /api/v1/pantry/<id>`
- `POST /api/v1/pantry/<id>/consume`
- `GET, POST /api/v1/grocery`
- `POST /api/v1/grocery/batch`
- `PATCH, DELETE /api/v1/grocery/<id>`
- `DELETE /api/v1/grocery/purchased`
- `POST /api/v1/grocery/<id>/purchase` (Atomic synchronization)
- `POST /api/v1/grocery/<id>/unpurchase`
- `PATCH /api/v1/grocery/<id>/purchase-correction`
- `POST /api/v1/grocery/from-meal-plan` (Smart grocery generation from Phase 5 meal plan)
- `GET /api/v1/recipes` (General recipe discovery with filters)
- `GET /api/v1/recipes/<id>` (Recipe details with pantry match)
- `GET /api/v1/recipes/recommended/pantry` (Section A: Pantry recommendations)
- `GET /api/v1/recipes/recommended/lab` (Section B: Lab report clinical recommendations)
- `GET /api/v1/recipes/<id>/availability` (Ingredient availability breakdown)
- `POST /api/v1/recipes/<id>/prepare` (Cooking & pantry inventory deduction)
- `POST /api/v1/recipes/<id>/add-missing-to-grocery` (Batch add missing recipe ingredients)
- `POST /api/v1/recipes/<id>/favorite` (Toggle recipe favorite)
- `GET /api/v1/recipes/favorites` (User favorite recipes)
- `GET /api/v1/recipes/history` (Recipe preparation history)

---

## Notes
- Meal values in the API: `breakfast`, `lunch`, `snack`, `dinner` (singular "snack", vs frontend "snacks")
- Nutrient math uses Python `Decimal` with `ROUND_HALF_UP` and quantizes to 2 decimals
- All nutritional values are IFCT-approximate sample data — see `data_notice` field
- SQLite in-memory is used for fast test execution; PostgreSQL (via `psycopg` 3 / Supabase session pooler) is used as the primary hosted database, with legacy MySQL 8 (`utf8mb4_unicode_ci`) also supported.
