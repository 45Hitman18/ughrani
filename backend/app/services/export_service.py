import csv
import io
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Bill, Challan, Party, Payment


def _paise_to_rupees_str(paise: int | None) -> str:
    if paise is None:
        return ""
    sign = "-" if paise < 0 else ""
    abs_p = abs(paise)
    return f"{sign}{abs_p // 100}.{abs_p % 100:02d}"


def export_csv(
    db: Session,
    business_id: uuid.UUID,
    dataset: str,
) -> tuple[bytes, str]:
    parties = db.execute(select(Party).where(Party.business_id == business_id)).scalars().all()
    party_map = {p.id: p.name for p in parties}

    buf = io.StringIO()
    writer = csv.writer(buf)

    if dataset == "bills":
        writer.writerow([
            "Bill Number", "Bill Date", "Due Date", "Credit Days",
            "Buyer", "Broker", "Amount (INR)", "Transport", "LR Number",
            "Bales", "Status", "Voided", "Void Reason",
        ])
        rows = db.execute(
            select(Bill).where(Bill.business_id == business_id).order_by(Bill.bill_date.asc())
        ).scalars()
        for b in rows:
            writer.writerow([
                b.bill_number,
                b.bill_date.isoformat(),
                b.due_date.isoformat(),
                b.credit_days,
                party_map.get(b.buyer_id, ""),
                party_map.get(b.broker_id, "") if b.broker_id else "",
                _paise_to_rupees_str(b.amount_paise),
                b.transport_name or "",
                b.lr_number or "",
                b.bale_count if b.bale_count is not None else "",
                b.status,
                "Yes" if b.is_voided else "No",
                b.voided_reason or "",
            ])
        filename = "ughrani-bills.csv"

    elif dataset == "payments":
        writer.writerow([
            "Payment Date", "Buyer", "Amount (INR)", "Katauti (INR)",
            "Mode", "Reference", "Voided", "Void Reason",
        ])
        rows = db.execute(
            select(Payment).where(Payment.business_id == business_id).order_by(Payment.payment_date.asc())
        ).scalars()
        for p in rows:
            writer.writerow([
                p.payment_date.isoformat(),
                party_map.get(p.buyer_id, ""),
                _paise_to_rupees_str(p.amount_paise),
                _paise_to_rupees_str(p.katauti_paise),
                p.mode,
                p.reference_number or "",
                "Yes" if p.is_voided else "No",
                p.voided_reason or "",
            ])
        filename = "ughrani-payments.csv"

    elif dataset == "parties":
        writer.writerow([
            "Firm Name", "Contact Person", "Types", "Phone", "City",
            "GSTIN", "Primary Broker", "Commission %", "Credit Limit (INR)",
            "Default Credit Days", "Language", "Voided",
        ])
        for p in sorted(parties, key=lambda x: x.name.lower()):
            comm = f"{(p.commission_bps or 0) // 100}.{(p.commission_bps or 0) % 100:02d}" if p.commission_bps is not None else ""
            writer.writerow([
                p.name,
                p.contact_person or "",
                ",".join(p.party_types or []),
                p.phone or "",
                p.city or "",
                p.gstin or "",
                party_map.get(p.primary_broker_id, "") if p.primary_broker_id else "",
                comm,
                _paise_to_rupees_str(p.credit_limit_paise),
                p.default_credit_days,
                p.preferred_language,
                "Yes" if p.is_voided else "No",
            ])
        filename = "ughrani-parties.csv"

    elif dataset == "challans":
        writer.writerow([
            "Challan Number", "Date", "Mill", "Process", "Unit",
            "Sent Qty", "Rate (INR)", "Allowed Shrinkage %",
            "Actual Shrinkage %", "Shortage Qty", "Expected Return",
            "Status", "Voided", "Void Reason",
        ])
        rows = db.execute(
            select(Challan).where(Challan.business_id == business_id).order_by(Challan.challan_date.asc())
        ).scalars()
        for c in rows:
            writer.writerow([
                c.challan_number,
                c.challan_date.isoformat(),
                party_map.get(c.job_worker_id, ""),
                c.process,
                c.unit,
                str(c.sent_meters),
                _paise_to_rupees_str(c.rate_per_unit_paise),
                str(c.expected_shrinkage_pct) if c.expected_shrinkage_pct is not None else "",
                str(c.actual_shrinkage_pct) if c.actual_shrinkage_pct is not None else "",
                str(c.shortage_qty) if c.shortage_qty is not None else "",
                c.expected_return_date.isoformat() if c.expected_return_date else "",
                c.status,
                "Yes" if c.is_voided else "No",
                c.voided_reason or "",
            ])
        filename = "ughrani-challans.csv"

    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dataset must be one of: bills, payments, parties, challans.",
        )

    # UTF-8 BOM ensures Excel/Tally renders ₹, Hindi, and Gujarati properly
    return buf.getvalue().encode("utf-8-sig"), filename
