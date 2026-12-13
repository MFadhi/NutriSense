# NutriSense

**Personalized nutrition, smarter meal planning, and everyday pantry management.**

![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-Backend-000000?logo=flask&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)
![Status](https://img.shields.io/badge/Status-In%20Development-orange)

## About the project

NutriSense is a full-stack web application that helps users make more informed food choices. It brings diet tracking, personalized meal plans, lab-report-based nutrition insights, hydration guidance, recipe discovery, and grocery management together in one place.

The idea is to go beyond counting calories: what a person eats should also account for their dietary preferences, health context, and the ingredients they already have at home. The project focuses on Indian food choices and explainable recommendations.

## Key features

| Feature | Description |
| --- | --- |
| Nutrition tracking | Log meals and monitor calories, macronutrients, and daily targets. |
| Indian food database | Search familiar foods and access their nutritional information. |
| Lab report insights | Record lab values and explore relevant dietary suggestions using transparent rules. |
| Personalized meal planning | Generate daily or weekly plans based on nutrition goals, preferences, and allergies. |
| Weather-aware hydration | Adjust water intake guidance using local weather conditions. |
| Pantry management | Keep track of ingredients, quantities, and expiry dates. |
| Recipe recommendations | Discover recipes based on available ingredients or confirmed lab values. |
| Smart grocery list | Identify missing ingredients and add them to a shopping list. |
| Grocery-to-pantry sync | Update pantry inventory when a purchase is confirmed. |
| Progress dashboard | Visualize nutrition and water intake over time. |

## How it works

```mermaid
flowchart TD
    A[User profile and food preferences] --> B[Nutrition recommendation engine]
    C[Confirmed lab values] --> B
    D[Indian food database] --> B
    B --> E[Personalized meal plan]
    F[Pantry inventory] --> G[Recipe recommendations]
    B --> G
    E --> H[Smart grocery list]
    G --> H
    H --> I[Confirm purchase]
    I --> F
    J[Local weather] --> K[Hydration guidance]
```

For example, a user can discover recipes using ingredients already in their pantry, send missing ingredients to the grocery list, and confirm purchases to update pantry stock. Separately, lab-informed suggestions help users understand why certain foods may be relevant to their nutrition goals.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite 7, JavaScript/JSX (with TypeScript tooling), Tailwind CSS |
| UI and visualization | React Router, Lucide, Recharts |
| Backend | Python 3.11+, Flask 3, REST API |
| Database | PostgreSQL (Psycopg 3, e.g. Supabase session pooler or local PostgreSQL); SQLite for local dev/testing; legacy MySQL/PyMySQL support |
| ORM and migrations | SQLAlchemy (with `joinedload`/`selectinload` query optimization), Flask-Migrate |
| Authentication | JSON Web Tokens (JWT), per-account session restoration (`useAccountSession`), autofill-safe login UI |
| Recommendations | Rule-based logic and ingredient matching |
| Weather | Open-Meteo API |
| Testing | pytest (backend tests), Vitest (`9` frontend tests) |

## Architecture

```mermaid
flowchart LR
    UI[React frontend] --> API[Flask REST API]
    API --> S[Application services]
    S --> DB[(PostgreSQL / SQLite)]
    S --> R[Recommendation rules]
    S --> W[Open-Meteo API]
```

The frontend handles user interactions, while the backend manages authentication, application logic, nutrition calculations, and database operations. Keeping the recommendation logic separate from the interface makes the rules easier to inspect and maintain.

## How AI was used during development

NutriSense was developed with assistance from Claude and ChatGPT. AI helped with planning features, splitting the work into phases, exploring implementation approaches, generating initial code, and troubleshooting issues.

The project was not designed around accepting AI output blindly. AI-assisted development still requires understanding the existing code, checking the generated changes against requirements, and validating interactions between modules. Nutrition recommendations use explicit application rules rather than relying solely on an LLM to generate health advice.

## What went wrong and what I learned

### 1. The initial scope was too broad

Food scanning was originally part of the project, but I removed it from the frontend and backend scope to focus on the main nutrition and meal-planning experience. This taught me that adding more features does not necessarily make a product more useful.

### 2. The grocery and pantry workflow needed more planning

A shopping list alone was not enough. Purchased ingredients also needed to appear in the pantry, and recipe suggestions needed to reflect the ingredients available. This made me realize the importance of thinking about the entire user journey instead of designing features in isolation.

### 3. Inventory updates involve more than adding quantities

Partial purchases, different measurement units, expiry dates, and repeated purchase confirmations are important edge cases. The backend design addresses these through unit normalization, purchase records, and transactional updates. The lesson was to define data consistency rules before connecting features together.

### 4. AI-generated code still needs engineering judgment

Working with AI across multiple phases made it important to preserve existing requirements and ensure that new changes did not conflict with earlier decisions. I learned to treat AI as a development assistant rather than a replacement for understanding the system.

## What I would do differently

- Define a smaller minimum viable product and its acceptance criteria before writing code.
- Design database relationships, API contracts, and grocery-to-pantry behavior before building the corresponding screens.
- Introduce automated integration tests earlier, particularly for inventory updates, user isolation, and recommendation filtering.
- Give AI tools smaller, more specific tasks and review changes before merging them.
- Set up a reproducible development environment and deploy a minimal working version earlier.
- Seek feedback from actual users and qualified nutrition professionals before expanding the health recommendation features.

## Project structure

```text
NutriSense/
├── src/                 # React frontend
├── backend/             # Flask backend
│   ├── app/             # Routes, services, models and configuration
│   ├── migrations/      # Database schema changes
│   ├── seed/            # Initial food data
│   ├── tests/           # Backend tests
│   ├── .env.example     # Backend configuration template
│   └── requirements.txt
├── docs/                # Project documentation
├── .env.example         # Frontend configuration template
├── package.json
├── vite.config.ts
└── README.md
```

## Getting started

### Prerequisites

- Node.js 22.12+ (or a newer compatible LTS release) and npm
- Python 3.11 or newer
- Git
- PostgreSQL (local PostgreSQL or hosted PostgreSQL such as Supabase session pooler; optional if using SQLite for local development)

### 1. Clone the repository

```bash
git clone https://github.com/MFadhi/NutriSense.git
cd NutriSense
```

### 2. Set up the backend

From the project root:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

On Windows, activate the environment with `.venv\Scripts\activate` (Command Prompt) or `.venv\Scripts\Activate.ps1` (PowerShell), and copy `.env.example` using the appropriate shell command.

For local development, edit `backend/.env` and configure PostgreSQL (`DATABASE_URL=postgresql:///nutrisense` or a hosted Supabase session pooler URI with `?sslmode=require`), SQLite (`DATABASE_URL=sqlite:///nutrilens_dev.db`), or a legacy MySQL connection string. Replace the example secret values and keep the environment file out of version control.

Generate a key for local lab-data encryption if using the laboratory features:

```bash
python -c "import os, base64; print(base64.b64encode(os.urandom(32)).decode())"
```

Set the output as `LAB_ENCRYPTION_KEY` in `backend/.env`. Keep the key private and stable for any data encrypted with it.

Apply the existing migrations, load food data, and start the backend:

```bash
flask --app app:create_app db upgrade
flask --app app:create_app seed-foods
flask --app app:create_app run --port 5001
```

The API base URL is `http://localhost:5001/api/v1`.

### 3. Set up the frontend

Open a second terminal at the project root:

```bash
npm ci
cp .env.example .env
npm run dev
```

Ensure the root `.env` contains:

```dotenv
VITE_API_URL=http://localhost:5001/api/v1
VITE_USE_MOCK=false
```

Open [http://localhost:5173](http://localhost:5173) in your browser. If Vite selects a different port, update the backend CORS configuration accordingly.

For a frontend-only preview, the configuration also provides a mock mode (`VITE_USE_MOCK=true`). Mock data is not a substitute for testing the full backend workflow.

See the [backend documentation](backend/README.md) for database initialization, API details, and deployment configuration. Some internal configuration names still use the earlier NutriLens name.

## Accounts and local review

With `VITE_USE_MOCK=false`, NutriSense restores the signed-in profile from the Flask API. The backend determines record ownership from the authenticated user ID. Logging out clears the account view. Guest records remain in this browser and are kept separate from saved accounts. Older browser records without a reliable owner are left untouched and are never automatically imported.

Migration `37aac7315d2e` adds optional display name, birth date and notification preferences to existing profiles. Apply it before running the updated backend. Existing accounts keep their saved data and need no reseed.

For local review with a separate SQLite database, open a terminal in `backend` and override any hosted connection in `.env` for this shell.

```bash
source .venv/bin/activate
export DATABASE_URL=sqlite:///account-review.db
export FLASK_ENV=development
export CORS_ORIGINS=http://localhost:5173
flask --app app db upgrade
flask --app app seed-foods
flask --app app run --port 5001
```

In a second terminal at the project root, run `VITE_API_URL=http://localhost:5001/api/v1 VITE_USE_MOCK=false npm run dev`. Use two test accounts on the same browser. Save a diary entry, a notification preference and a pantry item in the first. Verify the second has its own data, then sign back into the first and reload to check the saved values.

## Recent Implementation Highlights

- **PostgreSQL & Supabase Support**: Configured `psycopg` 3 and SSL-enabled connection pooling (`pool_pre_ping`, `pool_size`, `max_overflow` in `backend/app/config.py`) for PostgreSQL/Supabase alongside SQLite test/dev and legacy MySQL support.
- **Account Profiles & Autofill-Safe Auth**: Added migration `37aac7315d2e` (`display_name`, `dob`, `preferences`), isolated session restoration (`useAccountSession`), and autofill-safe login/registration forms (`AuthModal.jsx`, `Login.jsx`, `Register.jsx`) that clear state on tab switch or modal close.
- **Meal Planner Query Optimization**: Added eager loading (`joinedload(Food.category)`, `selectinload(Food.portions)`) and per-request food-pool caching in `MealPlannerEngine` to eliminate N+1 SQL round-trips when generating weekly plans against remote PostgreSQL.

## Testing

Run the backend test suite from the `backend` directory with its virtual environment active:

```bash
pytest -v
```

Run the frontend account/weather tests (`9 passed`) and production build from the repository root:

```bash
npm test
npm run build
```

Important scenarios to validate include authentication, dietary restrictions, pantry matching, purchase corrections, repeated purchase requests, and synchronization after ingredient consumption.

## Privacy and limitations

The backend design includes user consent for clinical data and encryption of stored lab values. These controls still require proper production configuration and security review. Do not commit API keys, database credentials, or real lab reports to this repository.

NutriSense is an educational project, not a medical device. Its food data and nutrition rules are not clinically validated and may be incomplete or approximate. Recommendations are informational and should not be used to diagnose, treat, or replace professional medical advice.

## Future improvements

- Expand and validate the Indian food and recipe datasets.
- Improve accessibility and responsive layouts through user testing.
- Strengthen integration testing and deployment automation.
- Improve recommendation quality with expert-reviewed rules.
- Add a public demo with synthetic data and a documented production setup.

## Project status

NutriSense is an academic project under active development. This repository includes the application source code and backend documentation. A live deployment and end-to-end production readiness are not asserted here.

---

GitHub: [MFadhi/NutriSense](https://github.com/MFadhi/NutriSense)
