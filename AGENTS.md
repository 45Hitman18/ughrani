# AGENTS.md

Before starting every task, read `docs/PROJECT.md` and `docs/DESIGN.md`.

## Mandatory Rules
1. **Money & measurements:** Store money as integer paise and meters as `Decimal`. Never use `float`.
2. **Tenant scoping:** Every table has `business_id`; every query must be filtered by `business_id`.
3. **Timezone & display:** Use `Asia/Kolkata` for dates. Format dates as `DD MMM YYYY` and amounts with Indian digit grouping (e.g. `₹4,20,000`).
4. **Backend services:** Put all business calculations only in backend services (`backend/`), and write `pytest` tests for each.
5. **No hard deletes:** Never hard-delete financial records; void them with a reason.
6. **Scope discipline:** Make targeted edits only. Do not rewrite working files or add features that were not asked for. Respect out-of-scope boundaries (no GST filing, no payroll, works alongside Tally).
7. **Task handoff:** After every task, list the changed files and how to verify them.
