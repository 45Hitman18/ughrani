from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import io
import uuid

from fastapi import HTTPException, status
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditLog, Business, Challan, ChallanReceipt, Party, ReceiptLine, User
from app.models.base import today_ist, utcnow
from app.services.khata_pdf_service import _ensure_fonts
from app.services.reminder_service import format_date_dd_mmm_yyyy, format_inr

PROCESS_DEFAULT_SHRINKAGE: dict[str, Decimal] = {
    "bleaching": Decimal("3.50"),
    "dyeing": Decimal("4.50"),
    "printing": Decimal("5.00"),
    "embroidery": Decimal("2.00"),
    "stitching": Decimal("1.50"),
}


def compute_shrinkage_and_shortage(
    sent_qty: Decimal,
    received_qty: Decimal,
    allowed_pct: Decimal,
) -> tuple[Decimal, Decimal]:
    """Exact Decimal math. Never uses float.

    actual_shrinkage_pct = (sent - received) / sent * 100
    shortage = max(0, sent * (1 - allowed_pct / 100) - received)
    """
    if sent_qty <= Decimal("0"):
        return Decimal("0.00"), Decimal("0.000")

    actual_pct = ((sent_qty - received_qty) / sent_qty) * Decimal("100")
    actual_pct = actual_pct.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    min_expected = sent_qty * (Decimal("1") - (allowed_pct / Decimal("100")))
    raw_shortage = min_expected - received_qty
    shortage = max(Decimal("0.000"), raw_shortage).quantize(
        Decimal("0.001"), rounding=ROUND_HALF_UP
    )
    return actual_pct, shortage


def _received_totals_for_challan(
    db: Session, business_id: uuid.UUID, challan_id: uuid.UUID
) -> tuple[Decimal, Decimal]:
    lines = list(
        db.execute(
            select(ReceiptLine).where(
                ReceiptLine.business_id == business_id,
                ReceiptLine.challan_id == challan_id,
                ReceiptLine.is_voided.is_(False),
            )
        ).scalars()
    )
    fresh = sum((Decimal(str(l.received_meters)) for l in lines), Decimal("0.000"))
    damaged = sum((Decimal(str(l.damaged_meters)) for l in lines), Decimal("0.000"))
    return fresh, damaged


def _serialize_challan(
    db: Session,
    challan: Challan,
    parties_by_id: dict[uuid.UUID, Party],
    today: date,
) -> dict:
    fresh, damaged = _received_totals_for_challan(db, challan.business_id, challan.id)
    total_received = fresh + damaged
    sent = Decimal(str(challan.sent_meters))
    pending = max(Decimal("0.000"), sent - total_received)
    allowed_pct = (
        Decimal(str(challan.expected_shrinkage_pct))
        if challan.expected_shrinkage_pct is not None
        else PROCESS_DEFAULT_SHRINKAGE.get(challan.process, Decimal("0.00"))
    )
    is_late = (
        challan.status != "closed"
        and not challan.is_voided
        and challan.expected_return_date is not None
        and challan.expected_return_date < today
    )
    display_status = "late" if is_late else challan.status
    shrinkage_above_limit = (
        challan.actual_shrinkage_pct is not None
        and Decimal(str(challan.actual_shrinkage_pct)) > allowed_pct
    )
    mill = parties_by_id.get(challan.job_worker_id)

    return {
        "id": str(challan.id),
        "challan_number": challan.challan_number,
        "challan_date": challan.challan_date.isoformat(),
        "job_worker_id": str(challan.job_worker_id),
        "mill_name": mill.name if mill else "Mill",
        "process": challan.process,
        "unit": challan.unit,
        "lot_number": challan.lot_number,
        "sent_qty": str(sent),
        "fresh_received_qty": str(fresh),
        "damaged_received_qty": str(damaged),
        "total_received_qty": str(total_received),
        "pending_qty": str(pending),
        "rate_per_unit_paise": challan.rate_per_unit_paise,
        "allowed_shrinkage_pct": str(allowed_pct),
        "expected_return_date": (
            challan.expected_return_date.isoformat()
            if challan.expected_return_date
            else None
        ),
        "actual_shrinkage_pct": (
            str(challan.actual_shrinkage_pct)
            if challan.actual_shrinkage_pct is not None
            else None
        ),
        "shortage_qty": (
            str(challan.shortage_qty) if challan.shortage_qty is not None else None
        ),
        "status": challan.status,
        "display_status": display_status,
        "is_late": is_late,
        "shrinkage_above_limit": shrinkage_above_limit,
        "notes": challan.notes,
        "is_voided": challan.is_voided,
    }


def list_challans(
    db: Session,
    business_id: uuid.UUID,
    mill_id: uuid.UUID | None = None,
    status_filter: str | None = None,
) -> list[dict]:
    today = today_ist()
    parties = db.execute(select(Party).where(Party.business_id == business_id)).scalars()
    parties_by_id = {p.id: p for p in parties}

    stmt = select(Challan).where(
        Challan.business_id == business_id,
        Challan.is_voided.is_(False),
    )
    if mill_id is not None:
        stmt = stmt.where(Challan.job_worker_id == mill_id)
    stmt = stmt.order_by(Challan.challan_date.desc(), Challan.challan_number.desc())

    rows = [
        _serialize_challan(db, c, parties_by_id, today)
        for c in db.execute(stmt).scalars().all()
    ]
    if status_filter and status_filter != "all":
        if status_filter == "late":
            rows = [r for r in rows if r["is_late"]]
        else:
            rows = [r for r in rows if r["status"] == status_filter]
    return rows


def create_challan(
    db: Session,
    actor: User,
    challan_number: str,
    challan_date: date,
    job_worker_id: uuid.UUID,
    process: str,
    unit: str,
    sent_qty: Decimal,
    lot_number: str | None,
    rate_per_unit_paise: int,
    allowed_shrinkage_pct: Decimal | None,
    expected_return_date: date | None,
    notes: str | None = None,
) -> dict:
    business_id = actor.business_id
    mill = db.execute(
        select(Party).where(Party.id == job_worker_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if mill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mill not found")

    pct = (
        allowed_shrinkage_pct
        if allowed_shrinkage_pct is not None
        else PROCESS_DEFAULT_SHRINKAGE.get(process, Decimal("0.00"))
    )

    challan = Challan(
        business_id=business_id,
        challan_number=challan_number.strip(),
        challan_date=challan_date,
        job_worker_id=job_worker_id,
        process=process,
        unit=unit,
        lot_number=lot_number.strip() if lot_number else None,
        sent_meters=sent_qty,
        rate_per_unit_paise=rate_per_unit_paise,
        expected_shrinkage_pct=pct,
        expected_return_date=expected_return_date,
        status="open",
        notes=notes,
    )
    db.add(challan)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Challan number already exists for this business.",
        )

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="challan",
            entity_id=str(challan.id),
            action="create",
            metadata_json={"challan_number": challan.challan_number, "sent_qty": str(sent_qty)},
        )
    )
    db.commit()
    db.refresh(challan)
    return _serialize_challan(db, challan, {mill.id: mill}, today_ist())


def record_inward_receipt(
    db: Session,
    actor: User,
    receipt_number: str,
    receipt_date: date,
    lines: list[dict],
    notes: str | None = None,
    owner_confirm_over_receipt: bool = False,
) -> dict:
    business_id = actor.business_id
    if not lines:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one receipt line is required.",
        )

    # Aggregate additions per challan to check over-receipt accurately
    added_by_challan: dict[uuid.UUID, Decimal] = {}
    for line in lines:
        cid = line["challan_id"]
        fresh = Decimal(str(line["fresh_qty"]))
        damaged = Decimal(str(line.get("damaged_qty", Decimal("0"))))
        if fresh < 0 or damaged < 0 or (fresh + damaged) <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Each line must have a positive fresh or damaged quantity.",
            )
        added_by_challan[cid] = added_by_challan.get(cid, Decimal("0")) + fresh + damaged

    target_ids = sorted(added_by_challan.keys(), key=str)
    challans = list(
        db.execute(
            select(Challan)
            .where(
                Challan.business_id == business_id,
                Challan.id.in_(target_ids),
                Challan.is_voided.is_(False),
            )
            .order_by(Challan.id.asc())
            .with_for_update()
        ).scalars()
    )
    challans_by_id = {c.id: c for c in challans}
    if len(challans_by_id) != len(target_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more challans were not found.",
        )

    # Guard against receiving more than sent without owner confirmation
    for cid in target_ids:
        ch = challans_by_id[cid]
        prev_fresh, prev_damaged = _received_totals_for_challan(db, business_id, cid)
        new_total = prev_fresh + prev_damaged + added_by_challan[cid]
        sent = Decimal(str(ch.sent_meters))
        if new_total > sent:
            if not owner_confirm_over_receipt:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Receiving exceeds sent quantity for challan {ch.challan_number}. Owner confirmation required.",
                )
            if actor.role != "owner":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only owner can confirm over-receipt beyond sent quantity.",
                )

    first_challan = challans_by_id[target_ids[0]]
    receipt = ChallanReceipt(
        business_id=business_id,
        challan_id=first_challan.id if len(target_ids) == 1 else None,
        job_worker_id=first_challan.job_worker_id,
        receipt_number=receipt_number.strip(),
        receipt_date=receipt_date,
        notes=notes,
    )
    db.add(receipt)
    db.flush()

    for line in lines:
        db.add(
            ReceiptLine(
                business_id=business_id,
                receipt_id=receipt.id,
                challan_id=line["challan_id"],
                lot_number=line.get("lot_number"),
                colour=line.get("colour"),
                received_meters=Decimal(str(line["fresh_qty"])),
                damaged_meters=Decimal(str(line.get("damaged_qty", Decimal("0")))),
                shrinkage_meters=Decimal("0.000"),
                notes=line.get("notes"),
            )
        )

    db.flush()

    for cid in target_ids:
        ch = challans_by_id[cid]
        if ch.status != "closed":
            ch.status = "partial"

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="challan_receipt",
            entity_id=str(receipt.id),
            action="create",
            metadata_json={
                "receipt_number": receipt.receipt_number,
                "challans_count": len(target_ids),
                "owner_confirm_over_receipt": owner_confirm_over_receipt,
            },
        )
    )
    db.commit()
    return {
        "id": str(receipt.id),
        "receipt_number": receipt.receipt_number,
        "receipt_date": receipt.receipt_date.isoformat(),
        "challan_ids": [str(cid) for cid in target_ids],
        "lines_count": len(lines),
    }


def close_challan(
    db: Session,
    actor: User,
    challan_id: uuid.UUID,
) -> dict:
    business_id = actor.business_id
    challan = db.execute(
        select(Challan)
        .where(
            Challan.id == challan_id,
            Challan.business_id == business_id,
            Challan.is_voided.is_(False),
        )
        .with_for_update()
    ).scalar_one_or_none()
    if challan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Challan not found")

    fresh, damaged = _received_totals_for_challan(db, business_id, challan.id)
    total_received = fresh + damaged
    sent = Decimal(str(challan.sent_meters))
    allowed_pct = (
        Decimal(str(challan.expected_shrinkage_pct))
        if challan.expected_shrinkage_pct is not None
        else PROCESS_DEFAULT_SHRINKAGE.get(challan.process, Decimal("0.00"))
    )

    actual_pct, shortage = compute_shrinkage_and_shortage(sent, total_received, allowed_pct)
    challan.actual_shrinkage_pct = actual_pct
    challan.shortage_qty = shortage
    challan.status = "closed"
    challan.closed_at = utcnow()

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="challan",
            entity_id=str(challan.id),
            action="close",
            metadata_json={
                "actual_shrinkage_pct": str(actual_pct),
                "shortage_qty": str(shortage),
            },
        )
    )
    db.commit()
    db.refresh(challan)
    parties = db.execute(select(Party).where(Party.business_id == business_id)).scalars()
    return _serialize_challan(db, challan, {p.id: p for p in parties}, today_ist())


def get_job_work_dashboard(db: Session, business_id: uuid.UUID) -> dict:
    all_challans = list_challans(db, business_id)
    by_mill: dict[str, dict] = {}
    late_challans = []
    high_shrinkage = []

    for c in all_challans:
        if c["status"] != "closed":
            mid = c["job_worker_id"]
            if mid not in by_mill:
                by_mill[mid] = {
                    "mill_id": mid,
                    "mill_name": c["mill_name"],
                    "open_challans": 0,
                    "pending_qty": Decimal("0.000"),
                }
            by_mill[mid]["open_challans"] += 1
            by_mill[mid]["pending_qty"] += Decimal(c["pending_qty"])

        if c["is_late"]:
            late_challans.append(c)
        if c["shrinkage_above_limit"]:
            high_shrinkage.append(c)

    cloth_at_mills = [
        {
            "mill_id": m["mill_id"],
            "mill_name": m["mill_name"],
            "open_challans": m["open_challans"],
            "pending_qty": str(m["pending_qty"]),
        }
        for m in by_mill.values()
    ]
    return {
        "cloth_at_mills": cloth_at_mills,
        "late_challans": late_challans,
        "high_shrinkage_challans": high_shrinkage,
    }


def _qty_times_rate_paise(qty: Decimal, rate_paise: int) -> int:
    return int((qty * Decimal(rate_paise)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def build_mill_statement(
    db: Session,
    business_id: uuid.UUID,
    mill_id: uuid.UUID,
    year: int,
    month: int,
    shortage_recovery_rate_paise: int,
    damage_recovery_rate_paise: int,
) -> dict:
    business = db.execute(select(Business).where(Business.id == business_id)).scalar_one()
    mill = db.execute(
        select(Party).where(Party.id == mill_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if mill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mill not found")

    month_start = date(year, month, 1)
    if month == 12:
        month_end = date(year + 1, 1, 1)
    else:
        month_end = date(year, month + 1, 1)

    challans = list(
        db.execute(
            select(Challan).where(
                Challan.business_id == business_id,
                Challan.job_worker_id == mill_id,
                Challan.is_voided.is_(False),
            )
        ).scalars()
    )
    challan_map = {c.id: c for c in challans}

    receipts = list(
        db.execute(
            select(ChallanReceipt).where(
                ChallanReceipt.business_id == business_id,
                ChallanReceipt.is_voided.is_(False),
                ChallanReceipt.receipt_date >= month_start,
                ChallanReceipt.receipt_date < month_end,
            )
        ).scalars()
    )
    receipt_ids = [r.id for r in receipts]

    fresh_total = Decimal("0.000")
    damaged_total = Decimal("0.000")
    gross_paise = 0

    if receipt_ids and challan_map:
        lines = db.execute(
            select(ReceiptLine).where(
                ReceiptLine.business_id == business_id,
                ReceiptLine.receipt_id.in_(receipt_ids),
                ReceiptLine.challan_id.in_(list(challan_map.keys())),
                ReceiptLine.is_voided.is_(False),
            )
        ).scalars()
        for line in lines:
            ch = challan_map[line.challan_id]  # type: ignore[index]
            fresh = Decimal(str(line.received_meters))
            dmg = Decimal(str(line.damaged_meters))
            fresh_total += fresh
            damaged_total += dmg
            gross_paise += _qty_times_rate_paise(fresh, ch.rate_per_unit_paise)

    shortage_total = Decimal("0.000")
    for ch in challans:
        if (
            ch.status == "closed"
            and ch.shortage_qty is not None
            and ch.closed_at is not None
            and month_start <= ch.closed_at.date() < month_end
        ):
            shortage_total += Decimal(str(ch.shortage_qty))

    shortage_recovery_paise = _qty_times_rate_paise(shortage_total, shortage_recovery_rate_paise)
    damage_recovery_paise = _qty_times_rate_paise(damaged_total, damage_recovery_rate_paise)
    net_paise = gross_paise - shortage_recovery_paise - damage_recovery_paise

    return {
        "business_name": business.name,
        "mill_id": str(mill.id),
        "mill_name": mill.name,
        "year": year,
        "month": month,
        "fresh_qty": str(fresh_total),
        "damaged_qty": str(damaged_total),
        "shortage_qty": str(shortage_total),
        "gross_paise": gross_paise,
        "shortage_recovery_rate_paise": shortage_recovery_rate_paise,
        "damage_recovery_rate_paise": damage_recovery_rate_paise,
        "shortage_recovery_paise": shortage_recovery_paise,
        "damage_recovery_paise": damage_recovery_paise,
        "net_payable_paise": net_paise,
    }


def generate_mill_statement_pdf(
    db: Session,
    business_id: uuid.UUID,
    mill_id: uuid.UUID,
    year: int,
    month: int,
    shortage_recovery_rate_paise: int,
    damage_recovery_rate_paise: int,
) -> tuple[bytes, str]:
    data = build_mill_statement(
        db,
        business_id,
        mill_id,
        year,
        month,
        shortage_recovery_rate_paise,
        damage_recovery_rate_paise,
    )
    font_reg, font_bold = _ensure_fonts()
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4
    margin = 16 * mm
    y = height - margin

    c.setFillColor(colors.HexColor("#1F3FB0"))
    c.setFont(font_bold, 18)
    c.drawString(margin, y, data["business_name"])
    c.setFillColor(colors.HexColor("#6D6A63"))
    c.setFont(font_reg, 9)
    c.drawRightString(width - margin, y, f"Statement: {year}-{month:02d}")
    y -= 7 * mm
    c.setFont(font_bold, 12)
    c.setFillColor(colors.HexColor("#141414"))
    c.drawString(margin, y, f"Monthly Mill Statement — {data['mill_name']}")
    y -= 4 * mm
    c.line(margin, y, width - margin, y)
    y -= 10 * mm

    rows = [
        ("Fresh Quantity Received", data["fresh_qty"]),
        ("Gross Charges (Fresh × Rate)", format_inr(data["gross_paise"])),
        (
            f"Shortage Recovery ({data['shortage_qty']} × {format_inr(data['shortage_recovery_rate_paise'])})",
            f"- {format_inr(data['shortage_recovery_paise'])}",
        ),
        (
            f"Damage Recovery ({data['damaged_qty']} × {format_inr(data['damage_recovery_rate_paise'])})",
            f"- {format_inr(data['damage_recovery_paise'])}",
        ),
        ("Net Payable", format_inr(data["net_payable_paise"])),
    ]
    for idx, (label, val) in enumerate(rows):
        c.setFont(font_bold if idx == len(rows) - 1 else font_reg, 11 if idx == len(rows) - 1 else 10)
        c.drawString(margin, y, label)
        c.drawRightString(width - margin, y, val)
        y -= 8 * mm
        c.setStrokeColor(colors.HexColor("#D2CFC7"))
        c.line(margin, y + 3 * mm, width - margin, y + 3 * mm)

    c.setFont(font_reg, 8)
    c.setFillColor(colors.HexColor("#6D6A63"))
    c.drawString(margin, margin, f"Generated on {format_date_dd_mmm_yyyy(today_ist())}")
    c.save()
    out = buf.getvalue()
    buf.close()
    filename = f"mill-statement-{year}-{month:02d}.pdf"
    return out, filename


def void_challan(
    db: Session,
    owner: User,
    challan_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    challan = db.execute(
        select(Challan)
        .where(Challan.id == challan_id, Challan.business_id == business_id)
        .with_for_update()
    ).scalar_one_or_none()
    if challan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Challan not found")
    if challan.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Challan is already voided.",
        )

    clean_reason = reason.strip()
    challan.is_voided = True
    challan.status = "voided"
    challan.voided_at = utcnow()
    challan.voided_reason = clean_reason
    challan.voided_by_user_id = owner.id

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="challan",
            entity_id=str(challan.id),
            action="void",
            reason=clean_reason,
        )
    )
    db.commit()
    db.refresh(challan)
    parties = db.execute(select(Party).where(Party.business_id == business_id)).scalars()
    return _serialize_challan(db, challan, {p.id: p for p in parties}, today_ist())


def void_challan_receipt(
    db: Session,
    owner: User,
    receipt_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    receipt = db.execute(
        select(ChallanReceipt)
        .where(ChallanReceipt.id == receipt_id, ChallanReceipt.business_id == business_id)
        .with_for_update()
    ).scalar_one_or_none()
    if receipt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receipt not found")
    if receipt.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Receipt is already voided.",
        )

    now = utcnow()
    clean_reason = reason.strip()
    receipt.is_voided = True
    receipt.voided_at = now
    receipt.voided_reason = clean_reason
    receipt.voided_by_user_id = owner.id

    lines = list(
        db.execute(
            select(ReceiptLine).where(
                ReceiptLine.business_id == business_id,
                ReceiptLine.receipt_id == receipt.id,
                ReceiptLine.is_voided.is_(False),
            )
        ).scalars()
    )
    touched_challan_ids = {l.challan_id for l in lines if l.challan_id is not None}
    for line in lines:
        line.is_voided = True
        line.voided_at = now
        line.voided_reason = clean_reason
        line.voided_by_user_id = owner.id

    db.flush()

    for cid in touched_challan_ids:
        ch = db.execute(
            select(Challan).where(Challan.id == cid, Challan.business_id == business_id)
        ).scalar_one_or_none()
        if ch is not None and not ch.is_voided and ch.status != "closed":
            f_qty, d_qty = _received_totals_for_challan(db, business_id, cid)
            ch.status = "partial" if (f_qty + d_qty) > 0 else "open"

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="challan_receipt",
            entity_id=str(receipt.id),
            action="void",
            reason=clean_reason,
        )
    )
    db.commit()
    return {"id": str(receipt.id), "is_voided": True, "voided_reason": clean_reason}


def list_challan_receipts(
    db: Session,
    business_id: uuid.UUID,
    mill_id: uuid.UUID | None = None,
) -> list[dict]:
    parties_by_id = {
        p.id: p.name
        for p in db.execute(select(Party).where(Party.business_id == business_id)).scalars()
    }
    challans_by_id = {
        c.id: c
        for c in db.execute(select(Challan).where(Challan.business_id == business_id)).scalars()
    }

    stmt = select(ChallanReceipt).where(ChallanReceipt.business_id == business_id)
    if mill_id is not None:
        stmt = stmt.where(ChallanReceipt.job_worker_id == mill_id)
    stmt = stmt.order_by(ChallanReceipt.receipt_date.desc(), ChallanReceipt.created_at.desc())

    receipts = list(db.execute(stmt).scalars())
    if not receipts:
        return []

    receipt_ids = [r.id for r in receipts]
    all_lines = list(
        db.execute(
            select(ReceiptLine)
            .where(
                ReceiptLine.business_id == business_id,
                ReceiptLine.receipt_id.in_(receipt_ids),
            )
            .order_by(ReceiptLine.created_at.asc())
        ).scalars()
    )
    lines_by_receipt: dict[uuid.UUID, list[dict]] = {}
    for line in all_lines:
        ch = challans_by_id.get(line.challan_id) if line.challan_id else None
        lines_by_receipt.setdefault(line.receipt_id, []).append(
            {
                "id": str(line.id),
                "challan_id": str(line.challan_id) if line.challan_id else None,
                "challan_number": ch.challan_number if ch else "—",
                "unit": ch.unit if ch else "meters",
                "lot_number": line.lot_number,
                "colour": line.colour,
                "fresh_qty": str(line.received_meters),
                "damaged_qty": str(line.damaged_meters),
                "notes": line.notes,
                "is_voided": line.is_voided,
            }
        )

    out: list[dict] = []
    for r in receipts:
        r_lines = lines_by_receipt.get(r.id, [])
        fresh_total = sum((Decimal(l["fresh_qty"]) for l in r_lines), Decimal("0"))
        dmg_total = sum((Decimal(l["damaged_qty"]) for l in r_lines), Decimal("0"))
        out.append(
            {
                "id": str(r.id),
                "receipt_number": r.receipt_number,
                "receipt_date": r.receipt_date.isoformat(),
                "job_worker_id": str(r.job_worker_id) if r.job_worker_id else None,
                "mill_name": parties_by_id.get(r.job_worker_id, "Mill")
                if r.job_worker_id
                else "Mill",
                "fresh_total": str(fresh_total),
                "damaged_total": str(dmg_total),
                "notes": r.notes,
                "is_voided": r.is_voided,
                "voided_reason": r.voided_reason,
                "lines": r_lines,
            }
        )
    return out
