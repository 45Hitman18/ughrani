# Ughrani

A phone-first **collection and job-work operations assistant** for small textile traders in **Surat, Ahmedabad, Jetpur, and Bhilwara**.

Ughrani works **alongside Tally** — it does **not** replace Tally, and intentionally excludes GST filing and payroll.

- **Live Frontend (Vercel):** https://ughrani.vercel.app
- **Landing Page:** https://ughrani.vercel.app/cliff-house.html
- **Repository:** https://github.com/45Hitman18/ughrani

---

## Key Features

### Collections & Ledger
- **Whom to Call Today (`/calls`):** Daily ranked call list prioritizing (1) broken promises, (2) oldest unpaid bills (90+/60+ days), and (3) largest collectible balance — with a 10-second call log drawer and quick date chips.
- **Bills & LR Tracking (`/bills`):** Quick-add drawer with buyer search, LR/bilty & bale count, 75+ day overdue and credit-limit warnings (owner override logged to `AuditLog`), 7 status filters, **April–March Financial Year (`FY 2026–27`) filter**, and inline disputes.
- **4-Bucket Bill Math:** Every bill splits cleanly into **Paid + Collectible + Disputed + Discounted = Bill Amount** (never includes disputed money in collectible totals).
- **Receive Payment (`/payments`):** Oldest-first auto-allocation with DB row locks, editable manual split, **katauti (settlement deduction)** support, unallocated advances + **Apply Advance** drawer, and owner-only void restoring balances.
- **Post-Dated Cheques (`/cheques`):** Week list & month calendar, 2-day deposit highlights, clear (creates payment), bounce (reverses payment + persistent red alert until follow-up logged), and owner-only void.
- **Dashboard (`/dashboard`):** Outstanding, collectible, disputed, unallocated advance, collected this month, cheques due this week, ageing breakdown, top 10 stuck buyers, broker commission due (earned strictly on collected cash), **Financial Year filter**, and **Daily Morning Digest** (copyable / WhatsApp-ready).

### Parties, Brokers & Communication
- **Parties Directory (`/parties`, `/parties/[id]`):** Buyers, brokers (dalals), and job-work mills with duplicate phone/name warnings, full chronological **History** timeline, and **Broker Commission & Payouts**.
- **WhatsApp Reminders & Khata PDF:** Editable `wa.me` payment reminders in **English, Hindi, and Gujarati** (excluding disputed amounts) + downloadable ReportLab Khata PDF with Unicode fonts (`₹`, Hindi, Gujarati).
- **Expiring Share Links:**
  - **Party Statement Share Link (`/statement/[token]`):** Read-only web khata with Print/Save PDF, view counter, expiry (7/14/30 days), and revoke support.
  - **Broker Portal View (`/broker-portal/[token]`):** Read-only link scoped strictly to a dalal's assigned buyers' overdue bills and their own commission earned/due.

### Job-Work, Proof & Tally Interop
- **Job-Work (`/job-work`):** Outward challans, multi-challan inward receipts, exact `Decimal` shrinkage & shortage calculation, over-receipt guard, late/high-shrinkage alerts, and monthly mill statement PDF.
- **Photo / PDF Attachments:** Phone camera-ready (`capture="environment"`) proof uploader for LR/bilty, delivery challans, and damaged cloth on bills and challans.
- **Tally Daybook / CSV Import (`/import`) & Export:** Upload Tally Sales/Receipts CSVs with dry-run preview, duplicate skipping, and auto-create missing buyers. Export UTF-8 BOM CSVs (`bills`, `payments`, `parties`, `challans`) and full JSON from `/profile`.

### Security, Usability & Operations
- **Auth & RBAC:** `scrypt` password hashing, `httpOnly` cookie sessions, login rate limiting, **owner vs. munim** enforcement on the backend, **tenant isolation (`business_id`)** on every query, password reset token flow, and owner-only **Audit Log Viewer (`/audit-logs`)**.
- **Idempotency Keys:** Deduplicates retries on bills, payments, cheques, challans, and receipts.
- **Global Quick Search (`Ctrl+K` / `Cmd+K`):** Jump directly to any party, bill #, LR #, or cheque # from anywhere.
- **Mobile-First & PWA:** Compact `360px` layouts, bottom navigation bar with `+` quick-add sheet, **Dark/Light theme toggle**, and **EN / HI / GU** interface translations.

---

## Engineering & Domain Rules

1. **Precision:** Money is stored as **integer paise**; cloth measurements are stored as **`Decimal`**. Never `float`.
2. **Tenant Isolation:** Every table includes `business_id`; every query is scoped by `business_id`.
3. **Dates & Formatting:** `Asia/Kolkata` timezone, displayed as `DD MMM YYYY` with Indian digit grouping (e.g. `₹4,20,000`).
4. **Backend-Only Calculations:** All financial and shrinkage calculations live in `backend/app/services/`, covered by `pytest`.
5. **No Hard Deletes:** Financial records are voided with a reason and logged in `AuditLog`.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | Next.js 15.5 (App Router), React 19, TypeScript, Tailwind CSS |
| **Backend** | FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, ReportLab |
| **Database** | PostgreSQL 16 (Docker / Render / Railway); SQLite supported for quick local dev |
| **Testing** | `pytest` (27 tests) & `tsc --noEmit` |
| **Hosting** | Vercel (`frontend/`), Render Blueprint (`render.yaml`) / Railway (`backend/railway.toml`) |

---

## Monorepo Structure

```text
Ughrani/
├── AGENTS.md                 # Mandatory repo engineering rules
├── render.yaml               # 1-click Render Blueprint (Postgres + FastAPI)
├── docker-compose.yml        # Local PostgreSQL 16
├── docs/
│   ├── PROJECT.md            # Product brief & rules
│   ├── DESIGN.md             # Visual design system
│   └── SCHEMA.md             # Database ER diagram & schema notes
├── backend/
│   ├── Dockerfile            # Production container (includes Noto fonts for PDFs)
│   ├── railway.toml          # Railway deployment config
│   ├── Procfile              # Process start command
│   ├── requirements.txt      # Python dependencies
│   ├── alembic/              # Migrations 0001–0011
│   ├── app/
│   │   ├── main.py           # FastAPI entry point & /health
│   │   ├── config.py         # Environment settings
│   │   ├── db.py             # SQLAlchemy engine (auto-normalizes postgres:// URLs)
│   │   ├── routes.py         # REST API endpoints
│   │   ├── schemas.py        # Pydantic request/response schemas
│   │   ├── models/           # Core, ledger, and job-work ORM models
│   │   └── services/         # All business logic (payments, disputes, FY, PDFs, etc.)
│   └── tests/                # 27 pytest integration & unit tests
└── frontend/
    ├── public/
    │   ├── cliff-house.html  # Animated textile landing page
    │   ├── images/           # Landing page assets
    │   └── manifest.json     # PWA manifest & service worker
    └── src/
        ├── app/              # App Router pages (/calls, /bills, /parties, /job-work, etc.)
        ├── components/       # UI primitives, drawers, global search, attachment panel
        └── lib/              # API client, Indian formatters, EN/HI/GU i18n
```

---

## Local Development

### Prerequisites
- Python **3.12+**
- Node.js **20+** & npm
- Docker Desktop *(optional — for PostgreSQL)*

### 1. Database (PostgreSQL via Docker)
```powershell
docker compose up -d
```

### 2. Backend (`backend/`)
```powershell
cd backend
copy .env.example .env
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000
```

- Health check: `GET http://localhost:8000/health`
- Run tests:
  ```powershell
  pytest -v
  ```

### 3. Frontend (`frontend/`)
```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

- App & Landing Page: `http://localhost:3000`
- Typecheck:
  ```powershell
  npx tsc --noEmit
  ```

### Demo Credentials (after seeding)
| Role | Email | Password |
| --- | --- | --- |
| **Owner** | `owner@shreelaxmitextiles.in` | `OwnerPass#2026` |
| **Munim** | `munim@shreelaxmitextiles.in` | `MunimPass#2026` |

---

## Production Deployment

### Backend — Render (Free Tier Blueprint)
1. Open [dashboard.render.com](https://dashboard.render.com) → **New + → Blueprint** → select `45Hitman18/ughrani`.
2. Render uses [`render.yaml`](render.yaml) to create:
   - `ughrani-db` (PostgreSQL)
   - `ughrani-api` (FastAPI via Docker, auto-runs `alembic upgrade head`)
3. Copy your live backend URL (e.g. `https://ughrani-api.onrender.com`).

> **Cross-domain cookies:** Production requires `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and `CORS_ORIGINS=https://ughrani.vercel.app` (already set in `render.yaml`).

### Frontend — Vercel
1. Set environment variable in Vercel (**ughrani → Settings → Environment Variables**):
   - `NEXT_PUBLIC_API_URL` = your live backend URL (no trailing slash)
2. Redeploy:
   ```powershell
   cd frontend
   vercel --prod --yes
   ```

---

## Out of Scope
- GST return filing / e-invoicing
- Payroll / HR
- Replacing Tally accounting
