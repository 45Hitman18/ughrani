<div align="center">

<!-- Header Banner -->
<h1>🧵 Ughrani</h1>
<h3><em>Every rupee chased. Every metre accounted.</em></h3>

<p>
  <strong>A phone-first collection &amp; grey-cloth job-work assistant for Indian textile traders</strong><br/>
  Built for <strong>Surat</strong> · <strong>Ahmedabad</strong> · <strong>Jetpur</strong> · <strong>Bhilwara</strong>
</p>

<p>
  <a href="https://ughrani.vercel.app">
    <img src="https://img.shields.io/badge/🌐_Live_App-ughrani.vercel.app-C07A58?style=for-the-badge" alt="Live App" />
  </a>
  <a href="https://ughrani-api.onrender.com/health">
    <img src="https://img.shields.io/badge/⚡_API_Health-Render_Live-1F3FB0?style=for-the-badge" alt="API Health" />
  </a>
  <a href="https://github.com/45Hitman18/ughrani">
    <img src="https://img.shields.io/badge/GitHub-45Hitman18%2Fughrani-15120F?style=for-the-badge&logo=github&logoColor=white" alt="GitHub" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Next.js-15.5-000000?style=flat-square&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/pytest-29_passing-2EA44F?style=flat-square&logo=pytest&logoColor=white" alt="pytest" />
  <img src="https://img.shields.io/badge/Languages-EN_|_हिन्दी_|_ગુજરાતી-C07A58?style=flat-square" alt="Languages" />
</p>

<p>
  <a href="https://ughrani.vercel.app"><strong>🚀 Open Live App</strong></a> ·
  <a href="https://ughrani.vercel.app/cliff-house.html"><strong>✨ Landing Page</strong></a> ·
  <a href="https://ughrani.vercel.app/about"><strong>📖 User Guide (EN/HI/GU)</strong></a> ·
  <a href="https://ughrani.vercel.app/login"><strong>🔐 Demo Login</strong></a>
</p>

</div>

---

## 🎯 Why Ughrani?

Small textile traders run on **long credit cycles (45–120+ days)**, **dalals (brokers)**, **katauti deductions**, **post-dated cheques (PDCs)**, and **grey cloth job-work mills** where cloth returns in parts with shrinkage.

> **Ughrani works *alongside* Tally** — it does **not** replace Tally, and intentionally excludes **GST filing** and **payroll**.  
> Designed for **owner** & **munim** on phones: adding a bill or logging a call takes **under 15 seconds**.

---

## ✨ Key Features

<table>
<tr>
<td width="50%" valign="top">

### 📞 Collections &amp; Daily Calling
- **Whom to Call Today (`/calls`)** — ranked daily by:
  1. 🔴 **Broken promises**
  2. 🟠 **Oldest unpaid bills** (90+ / 60+ days)
  3. 💰 **Largest collectible balance**
- **10-Second Call Log** — Tomorrow / Monday / +7 days chips
- **Daily Morning Digest** — one-tap copyable WhatsApp summary (top 5 calls, PDCs due in 2 days, bounced PDCs, late mill challans)
- **Global Quick Search (`Ctrl+K`)** — jump to any party, bill #, LR #, or cheque #

</td>
<td width="50%" valign="top">

### 🧾 Bills, Payments &amp; Cheques
- **Quick-Add Bills (`/bills`)** — LR / bilty, transport, bales, **75+ day overdue &amp; credit-limit guards** (owner override logged)
- **Edit Bill Details** — update credit days, transport, LR #, bales, and notes
- **4-Bucket Bill Math** — `Paid + Collectible + Disputed + Discounted = Bill Amount`
- **Receive Payment (`/payments`)** — oldest-first auto-allocation with DB row locks, manual split, **katauti**, &amp; **Apply Advance** drawer
- **PDCs (`/cheques`)** — week list, month calendar, 2-day deposit highlights, clear/bounce reversals, &amp; persistent red bounce alerts

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🧵 Job-Work Mills &amp; Proof
- **Outward Challans (`/job-work`)** — track grey cloth sent for bleaching, dyeing, printing, embroidery, or stitching
- **Multi-Challan Inward Receipts** — exact `Decimal` shrinkage % &amp; shortage calculation, over-receipt guard
- **Inward Receipt History &amp; Void** — owner-only void recalculating challan status
- **Monthly Mill Statement PDF** — fresh qty × rate minus shortage/damage recoveries
- **📸 Phone Camera Attachments** — snap LR / bilty, challans &amp; damaged cloth directly from mobile

</td>
<td width="50%" valign="top">

### 🤝 Parties, Dalals &amp; Tally Interop
- **Parties Directory (`/parties`)** — buyers, brokers &amp; mills with duplicate warnings &amp; full chronological **History** timeline
- **Broker Commission &amp; Payouts** — commission earned strictly on collected cash
- **WhatsApp Reminders &amp; Khata PDF** — EN / हिन्दी / ગુજરાતી messages (disputes excluded) + Unicode PDFs (`₹`, Hindi, Gujarati)
- **🔗 Expiring Share Links** — read-only **Party Statement** &amp; scoped **Broker Portal** links
- **Tally CSV Import &amp; Export** — dry-run preview import + UTF-8 BOM CSV/JSON exports

</td>
</tr>
</table>

---

## 🔐 Security, Precision &amp; Polish

- 🧮 **Exact Math Only** — money stored as **integer paise**, cloth meters as **`Decimal`** (never `float`)
- 🏢 **Strict Tenant Isolation** — every table has `business_id`; every query is filtered by `business_id`
- 🌏 **India-Ready Formatting** — `Asia/Kolkata` timezone, `DD MMM YYYY` dates, Indian digit grouping (`₹4,20,000`), and **April–March Financial Year (`FY 2026–27`)** filters
- 👥 **Owner vs. Munim RBAC** — hashed passwords (`scrypt`), `httpOnly` cookie sessions, login rate limiting, **owner-only void / credit limits / export / audit log / deactivate munim** (with immediate session revocation)
- 📧 **Password Reset Emails** — built-in **Resend** &amp; **SMTP** delivery with console fallback in dev
- 🔁 **Idempotency Keys** — safe retries with zero duplicate bills, payments, cheques, challans, or receipts
- 📝 **Zero Hard Deletes** — financial records are always voided with a reason and logged in **`AuditLog`**
- 🌗 **Dark / Light Theme** + **Mobile Bottom Bar** + **PWA Installable** + **EN / हिन्दी / ગુજરાતી** UI translations

---

## 🏗️ Architecture

```mermaid
flowchart LR
    U["📱 Trader / Munim<br/>(Phone & Desktop)"] --> FE["▲ Next.js 15.5 Frontend<br/>(Vercel · ughrani.vercel.app)"]
    FE -- "HTTPS + httpOnly Cookie" --> BE["⚡ FastAPI Backend<br/>(Render · ughrani-api.onrender.com)"]
    BE --> DB[("🐘 PostgreSQL 16<br/>(Tenant-Scoped · 11 Migrations)")]
    BE --> PDF["📄 ReportLab PDFs<br/>(Unicode ₹ / HI / GU)"]
    BE --> MAIL["📧 Email Service<br/>(Resend / SMTP)"]
    FE --> WA["💬 WhatsApp<br/>(wa.me Deep Links)"]
```

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | ![Next.js](https://img.shields.io/badge/Next.js_15.5-000?style=flat-square&logo=next.js) ![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=000) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=fff) ![Tailwind](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=fff) |
| **Backend** | ![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=fff) ![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy_2-D71F00?style=flat-square) ![Alembic](https://img.shields.io/badge/Alembic-11_Migrations-444?style=flat-square) ![ReportLab](https://img.shields.io/badge/ReportLab-Unicode_PDF-C07A58?style=flat-square) |
| **Database** | ![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?style=flat-square&logo=postgresql&logoColor=fff) ![SQLite](https://img.shields.io/badge/SQLite-Local_Dev-003B57?style=flat-square&logo=sqlite&logoColor=fff) |
| **Testing** | ![pytest](https://img.shields.io/badge/pytest-29%2F29_passing-2EA44F?style=flat-square&logo=pytest&logoColor=fff) ![TypeScript](https://img.shields.io/badge/tsc--noEmit-0_errors-3178C6?style=flat-square) |
| **Hosting** | ![Vercel](https://img.shields.io/badge/Vercel-Frontend-000?style=flat-square&logo=vercel) ![Render](https://img.shields.io/badge/Render-FastAPI_+_Postgres-46E3B7?style=flat-square&logo=render&logoColor=000) ![Railway](https://img.shields.io/badge/Railway-Ready-0B0D0E?style=flat-square&logo=railway) |

---

## 📂 Project Structure

<details>
<summary><strong>Click to expand full monorepo tree</strong></summary>

```text
Ughrani/
├── AGENTS.md                  # Mandatory repo engineering rules
├── render.yaml                # 1-click Render Blueprint (Postgres + FastAPI)
├── docker-compose.yml         # Local PostgreSQL 16
├── docs/
│   ├── PROJECT.md             # Product brief & rules
│   ├── DESIGN.md              # Editorial design system
│   └── SCHEMA.md              # Database ER diagram & schema notes
├── backend/
│   ├── Dockerfile             # Production container (auto-migrates + seeds + Noto fonts)
│   ├── railway.toml           # Railway deployment config
│   ├── Procfile               # Process start command
│   ├── requirements.txt       # Python dependencies
│   ├── alembic/               # Migrations 0001 → 0011
│   ├── app/
│   │   ├── main.py            # FastAPI entrypoint & /health
│   │   ├── config.py          # Environment settings (DB, CORS, cookies, email)
│   │   ├── db.py              # SQLAlchemy engine (normalizes postgres:// URLs)
│   │   ├── routes.py          # Full REST API
│   │   ├── schemas.py         # Pydantic v2 schemas
│   │   ├── security.py        # Password hashing & login rate limiter
│   │   ├── seed.py            # Idempotent demo textile dataset
│   │   ├── models/            # Core, ledger & job-work ORM models
│   │   └── services/          # All business logic (payments, disputes, FY, PDFs, email)
│   └── tests/                 # 29 pytest integration & unit tests
└── frontend/
    ├── public/
    │   ├── cliff-house.html   # Animated textile landing page
    │   ├── images/            # Custom editorial textile visuals
    │   └── manifest.json      # PWA manifest & service worker
    └── src/
        ├── app/               # 18 App Router pages (/about, /calls, /bills, /parties, etc.)
        ├── components/        # UI kit, drawers, Ctrl+K search, attachment panel
        └── lib/               # API client, Indian formatters, EN/HI/GU i18n
```

</details>

---

## 🔑 Demo Login (Live &amp; Local)

| Role | Email | Password | Permissions |
| :--- | :--- | :--- | :--- |
| 👑 **Owner** | `owner@shreelaxmitextiles.in` | `OwnerPass#2026` | Full access (void, credit limits, team, export, audit log) |
| 🧑‍💼 **Munim** | `munim@shreelaxmitextiles.in` | `MunimPass#2026` | Add/edit entries, receipts, calls &amp; attachments |

> Demo business **Shree Laxmi Textiles (Surat)** comes pre-seeded with **2 brokers**, **8 buyers**, **2 mills**, **30 bills**, payments, disputes, cheques, follow-ups &amp; job-work challans.

---

## 💻 Local Setup

### 1️⃣ Database (Optional — PostgreSQL via Docker)
```powershell
docker compose up -d
```

### 2️⃣ Backend (`backend/`)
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
- ✅ Health check: `GET http://localhost:8000/health`
- 🧪 Run tests: `pytest -v` (**29 passed**)

### 3️⃣ Frontend (`frontend/`)
```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```
- 🌐 Open: `http://localhost:3000`
- ✅ Typecheck: `npx tsc --noEmit` (**0 errors**)

---

## ☁️ Production Deployment

### Backend — Render Blueprint
1. Open [dashboard.render.com](https://dashboard.render.com) → **New + → Blueprint** → select `45Hitman18/ughrani`.
2. Render provisions **`ughrani-db`** (PostgreSQL) + **`ughrani-api`** (FastAPI) via [`render.yaml`](render.yaml).
3. Startup runs `alembic upgrade head && python -m app.seed && uvicorn ...` automatically.
4. *(Optional)* Add `RESEND_API_KEY` or `SMTP_*` env vars to send real password-reset emails.

> **Cross-domain cookie requirement:** `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and `CORS_ORIGINS=https://ughrani.vercel.app`.

### Frontend — Vercel
1. Set `NEXT_PUBLIC_API_URL=https://ughrani-api.onrender.com` in **Vercel → Settings → Environment Variables**.
2. Deploy:
```powershell
cd frontend
vercel --prod --yes
```

---

## 🚫 Out of Scope
- ❌ GST return filing / e-invoicing
- ❌ Payroll / HR
- ❌ Replacing Tally accounting

---

<div align="center">

**Built with care for India's textile hubs — Surat · Ahmedabad · Jetpur · Bhilwara**

<p>
  <a href="https://ughrani.vercel.app">🌐 Live App</a> ·
  <a href="https://ughrani.vercel.app/about">📖 Guide</a> ·
  <a href="https://github.com/45Hitman18/ughrani">⭐ Star on GitHub</a>
</p>

</div>
