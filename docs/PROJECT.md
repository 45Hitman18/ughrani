# Project Overview — Ughrani

## Product
A collection and operations assistant for small textile traders in Surat, Ahmedabad, Jetpur, and Bhilwara.

- Works alongside **Tally** and does **not** replace it.
- **Out of scope:** GST filing, payroll.

## Users
- **Trader (owner)** and **munim (clerk)**, mostly using phones.
- **Speed target:** Adding a bill or logging a payment must take under 15 seconds.

## Domain
- **Long credit cycles:** Typically 45–90 days, often stretching to 120+ days.
- **Brokers (dalals):** Earn 1–2% commission and chase buyers for payment.
- **Deductions (katauti):** Common on settlements and adjustments.
- **Part payments:** Lump-sum part payments against outstanding bills.
- **Post-dated cheques (PDCs):** Tracked as part of collections.
- **Grey cloth job-work:** Sent to job-work mills on delivery challans and returned in parts with shrinkage.

## Tech Stack
- **Frontend (`frontend/`):** Next.js (App Router), TypeScript, Tailwind CSS
- **Backend (`backend/`):** FastAPI, SQLAlchemy 2, Alembic, Pydantic
- **Database:** PostgreSQL
- **Testing:** `pytest`

## Repository Layout
```
Ughrani/
├── AGENTS.md
├── docs/
│   ├── PROJECT.md
│   └── DESIGN.md   # UI and design guidelines (when added)
├── frontend/       # Next.js App Router application
└── backend/        # FastAPI application, Alembic migrations, pytest suite
```

## Engineering & Domain Rules
1. **Precision:** Money is stored as integer **paise**; meters are stored as **`Decimal`**. Never use `float` for money or measurements.
2. **Tenant isolation:** Every table includes `business_id`; every query must be filtered by `business_id`.
3. **Dates & formatting:** Dates use the `Asia/Kolkata` timezone. Display dates as `DD MMM YYYY` and currency with Indian digit grouping (e.g. `₹4,20,000`).
4. **Business logic location:** All business calculations live only in backend services, each covered by unit tests.
5. **Auditability:** Financial records are never hard-deleted; they are voided with a reason.
6. **Change discipline:** Make targeted edits. Do not rewrite working files or add unrequested features.
7. **Verification reporting:** After each task, list changed files and how to verify the changes.
