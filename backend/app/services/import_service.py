import csv
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import io
import re

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Party, User
from app.models.base import today_ist
from app.services import payment_service


_DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%d %b %Y",
    "%d-%b-%Y",
    "%d-%b-%y",
    "%d %b %y",
    "%d.%m.%Y",
)

_BILL_ALIASES = {
    "bill_number": ("bill_number", "bill no", "bill number", "voucher no", "vch no", "invoice no", "inv no"),
    "bill_date": ("bill_date", "date", "bill date", "voucher date", "invoice date"),
    "buyer_name": ("buyer_name", "buyer", "party name", "party", "particulars", "customer", "firm name"),
    "amount": ("amount", "gross total", "total", "bill amount", "debit", "amount rs", "value"),
    "credit_days": ("credit_days", "credit days", "days", "credit"),
    "broker_name": ("broker_name", "broker", "dalal", "agent"),
    "transport_name": ("transport_name", "transport", "transporter"),
    "lr_number": ("lr_number", "lr no", "lr number", "bilty", "bilty no"),
    "bale_count": ("bale_count", "bales", "bale count", "packages"),
    "notes": ("notes", "narration", "remarks", "note"),
}

_PAYMENT_ALIASES = {
    "payment_date": ("payment_date", "date", "receipt date", "voucher date"),
    "buyer_name": ("buyer_name", "buyer", "party name", "party", "particulars", "customer", "firm name"),
    "amount": ("amount", "credit", "received", "total", "amount rs", "value"),
    "katauti": ("katauti", "discount", "deduction", "katauti rs"),
    "mode": ("mode", "payment mode", "method", "type", "voucher type"),
    "reference_number": ("reference_number", "reference", "ref", "ref no", "voucher no", "vch no", "utr"),
    "notes": ("notes", "narration", "remarks", "note"),
}


def _norm_header(h: str) -> str:
    return re.sub(r"[\s_\-\.]+", " ", (h or "").strip().lower())


def _map_columns(headers: list[str], aliases: dict[str, tuple[str, ...]]) -> dict[str, str]:
    norm_to_orig = {_norm_header(h): h for h in headers if h}
    mapped: dict[str, str] = {}
    for canonical, candidates in aliases.items():
        for cand in candidates:
            key = _norm_header(cand)
            if key in norm_to_orig:
                mapped[canonical] = norm_to_orig[key]
                break
    return mapped


def parse_rupees_to_paise(raw: str | None) -> int:
    if raw is None:
        raise ValueError("Missing amount")
    cleaned = str(raw).strip()
    if not cleaned:
        raise ValueError("Empty amount")
    cleaned = cleaned.replace("₹", "").replace("Rs.", "").replace("Rs", "").replace("INR", "")
    cleaned = cleaned.replace(",", "").strip()
    # Strip trailing Dr / Cr markers from Tally exports
    cleaned = re.sub(r"\s*(dr|cr)\.?$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        dec = Decimal(cleaned)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid amount '{raw}'") from exc
    if dec < 0:
        raise ValueError("Amount cannot be negative")
    return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def parse_flexible_date(raw: str | None) -> date:
    if raw is None:
        raise ValueError("Missing date")
    cleaned = str(raw).strip()
    if not cleaned:
        raise ValueError("Empty date")
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Invalid date '{raw}' (use DD-MM-YYYY, YYYY-MM-DD, or DD MMM YYYY)")


def _normalize_mode(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if "upi" in val:
        return "upi"
    if "cash" in val:
        return "cash"
    if "angadia" in val:
        return "angadia"
    if "cheque" in val or "chq" in val:
        return "cheque"
    return "rtgs_neft"


def get_tally_template_csv(dataset: str) -> tuple[str, str]:
    ds = (dataset or "").strip().lower()
    if ds == "bills":
        content = (
            "\ufeffBill No,Date,Party Name,Amount,Credit Days,Broker,Transport,LR No,Bales,Narration\n"
            "TALLY-101,15-12-2026,Shree Radhe Sarees,125000,60,Maheshbhai Shah,VRL Logistics,LR-9921,4,Imported from Tally\n"
        )
        return content, "ughrani-tally-bills-template.csv"
    if ds == "payments":
        content = (
            "\ufeffDate,Party Name,Amount,Katauti,Mode,Reference,Narration\n"
            "20-12-2026,Shree Radhe Sarees,50000,500,RTGS/NEFT,UTR882211,Part receipt from Tally\n"
        )
        return content, "ughrani-tally-payments-template.csv"
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="dataset must be 'bills' or 'payments'",
    )


def import_tally_csv(
    db: Session,
    actor: User,
    dataset: str,
    csv_bytes: bytes,
    dry_run: bool = True,
    create_missing_parties: bool = False,
) -> dict:
    ds = (dataset or "").strip().lower()
    if ds not in ("bills", "payments"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="dataset must be 'bills' or 'payments'",
        )

    try:
        text = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = csv_bytes.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="CSV has no header row.")

    aliases = _BILL_ALIASES if ds == "bills" else _PAYMENT_ALIASES
    col = _map_columns(reader.fieldnames, aliases)
    required = ("bill_number", "bill_date", "buyer_name", "amount") if ds == "bills" else ("payment_date", "buyer_name", "amount")
    missing = [k for k in required if k not in col]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Missing required CSV column(s): {', '.join(missing)}",
        )

    business_id = actor.business_id
    parties = list(
        db.execute(
            select(Party).where(Party.business_id == business_id, Party.is_voided.is_(False))
        ).scalars()
    )
    parties_by_name = {p.name.strip().lower(): p for p in parties}

    existing_bill_numbers: set[str] = set()
    if ds == "bills":
        existing_bill_numbers = {
            bn.strip().lower()
            for bn in db.execute(
                select(Bill.bill_number).where(Bill.business_id == business_id)
            ).scalars()
        }

    rows_report: list[dict] = []
    imported_count = 0
    skipped_count = 0
    error_count = 0
    created_parties: list[str] = []
    seen_bill_numbers: set[str] = set()
    today = today_ist()

    for idx, raw_row in enumerate(reader, start=2):
        # Skip completely empty lines
        if not any((v or "").strip() for v in raw_row.values()):
            continue

        try:
            buyer_name = (raw_row.get(col["buyer_name"]) or "").strip()
            if not buyer_name:
                raise ValueError("Missing party/buyer name")

            amount_paise = parse_rupees_to_paise(raw_row.get(col["amount"]))
            if amount_paise <= 0:
                raise ValueError("Amount must be greater than zero")

            buyer_key = buyer_name.lower()
            buyer = parties_by_name.get(buyer_key)
            if buyer is None:
                if create_missing_parties:
                    if dry_run:
                        if buyer_name not in created_parties:
                            created_parties.append(buyer_name)
                    else:
                        buyer = Party(
                            business_id=business_id,
                            name=buyer_name,
                            party_types=["buyer"],
                            default_credit_days=60,
                            preferred_language="en",
                        )
                        db.add(buyer)
                        db.flush()
                        parties_by_name[buyer_key] = buyer
                        created_parties.append(buyer_name)
                else:
                    raise ValueError(f"Party '{buyer_name}' not found (enable auto-create parties to add)")

            if ds == "bills":
                bill_number = (raw_row.get(col["bill_number"]) or "").strip()
                if not bill_number:
                    raise ValueError("Missing bill number")
                bn_key = bill_number.lower()
                if bn_key in existing_bill_numbers or bn_key in seen_bill_numbers:
                    skipped_count += 1
                    rows_report.append(
                        {
                            "row": idx,
                            "reference": bill_number,
                            "party": buyer_name,
                            "amount_paise": amount_paise,
                            "status": "skipped",
                            "reason": "Duplicate bill number",
                        }
                    )
                    continue
                seen_bill_numbers.add(bn_key)

                bill_date = parse_flexible_date(raw_row.get(col["bill_date"]))
                default_days = buyer.default_credit_days if buyer is not None else 60
                credit_raw = (raw_row.get(col["credit_days"]) or "").strip() if "credit_days" in col else ""
                credit_days = int(credit_raw) if credit_raw else default_days
                due_date = bill_date + timedelta(days=credit_days)

                broker_id = buyer.primary_broker_id if buyer is not None else None
                if "broker_name" in col:
                    b_name = (raw_row.get(col["broker_name"]) or "").strip().lower()
                    if b_name and b_name in parties_by_name:
                        broker_id = parties_by_name[b_name].id

                transport_name = (raw_row.get(col["transport_name"]) or "").strip() or None if "transport_name" in col else None
                lr_number = (raw_row.get(col["lr_number"]) or "").strip() or None if "lr_number" in col else None
                bale_raw = (raw_row.get(col["bale_count"]) or "").strip() if "bale_count" in col else ""
                bale_count = int(bale_raw) if bale_raw else None
                notes = (raw_row.get(col["notes"]) or "").strip() or None if "notes" in col else None

                if not dry_run and buyer is not None:
                    bill = Bill(
                        business_id=business_id,
                        bill_number=bill_number,
                        bill_date=bill_date,
                        buyer_id=buyer.id,
                        broker_id=broker_id,
                        amount_paise=amount_paise,
                        credit_days=credit_days,
                        due_date=due_date,
                        transport_name=transport_name,
                        lr_number=lr_number,
                        bale_count=bale_count,
                        status="overdue" if due_date < today else "open",
                        notes=notes,
                    )
                    db.add(bill)
                    existing_bill_numbers.add(bn_key)

                imported_count += 1
                rows_report.append(
                    {
                        "row": idx,
                        "reference": bill_number,
                        "party": buyer_name,
                        "amount_paise": amount_paise,
                        "status": "ready" if dry_run else "imported",
                        "reason": None,
                    }
                )
            else:
                payment_date = parse_flexible_date(raw_row.get(col["payment_date"]))
                katauti_raw = (raw_row.get(col["katauti"]) or "").strip() if "katauti" in col else ""
                katauti_paise = parse_rupees_to_paise(katauti_raw) if katauti_raw else 0
                mode = _normalize_mode(raw_row.get(col["mode"])) if "mode" in col else "rtgs_neft"
                ref = (raw_row.get(col["reference_number"]) or "").strip() or None if "reference_number" in col else None
                notes = (raw_row.get(col["notes"]) or "").strip() or None if "notes" in col else None

                if not dry_run and buyer is not None:
                    payment_service.receive_payment(
                        db=db,
                        actor=actor,
                        buyer_id=buyer.id,
                        payment_date=payment_date,
                        amount_paise=amount_paise,
                        mode=mode,
                        reference_number=ref,
                        notes=notes,
                        katauti_paise=katauti_paise,
                        allocations=None,
                    )

                imported_count += 1
                rows_report.append(
                    {
                        "row": idx,
                        "reference": ref or payment_date.strftime("%d %b %Y"),
                        "party": buyer_name,
                        "amount_paise": amount_paise,
                        "status": "ready" if dry_run else "imported",
                        "reason": None,
                    }
                )
        except Exception as exc:
            error_count += 1
            rows_report.append(
                {
                    "row": idx,
                    "reference": "",
                    "party": (raw_row.get(col.get("buyer_name", ""), "") or "").strip(),
                    "amount_paise": 0,
                    "status": "error",
                    "reason": str(exc),
                }
            )

    if not dry_run:
        db.add(
            AuditLog(
                business_id=business_id,
                actor_user_id=actor.id,
                entity_type="tally_import",
                entity_id=ds,
                action="imported",
                metadata_json={
                    "dataset": ds,
                    "imported_count": imported_count,
                    "skipped_count": skipped_count,
                    "error_count": error_count,
                    "created_parties": created_parties,
                },
            )
        )
        db.commit()

    return {
        "dataset": ds,
        "dry_run": dry_run,
        "total_rows": len(rows_report),
        "imported_count": imported_count,
        "skipped_count": skipped_count,
        "error_count": error_count,
        "created_parties": created_parties,
        "rows": rows_report[:200],
    }
