from datetime import date
import urllib.parse
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Business, Dispute, FollowUp, Party, Payment, User
from app.models.base import today_ist
from app.services.dispute_service import compute_bill_buckets


def format_inr(paise: int) -> str:
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    rupees = abs_paise // 100
    rem = abs_paise % 100

    s = str(rupees)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        grouped = ",".join(groups) + "," + tail
    else:
        grouped = s

    if rem == 0:
        return f"{sign}₹{grouped}"
    return f"{sign}₹{grouped}.{rem:02d}"


def format_date_dd_mmm_yyyy(d: date) -> str:
    return d.strftime("%d %b %Y")


def _digits_for_whatsapp(phone: str | None) -> str:
    if not phone:
        return ""
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) == 10:
        return f"91{digits}"
    return digits


def build_whatsapp_reminder(
    db: Session,
    business_id: uuid.UUID,
    party_id: uuid.UUID,
    language: str | None = None,
) -> dict:
    business = db.execute(
        select(Business).where(Business.id == business_id)
    ).scalar_one()
    party = db.execute(
        select(Party).where(Party.id == party_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if party is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Party not found")

    broker = None
    if party.primary_broker_id is not None:
        broker = db.execute(
            select(Party).where(
                Party.id == party.primary_broker_id,
                Party.business_id == business_id,
            )
        ).scalar_one_or_none()

    bills = list(
        db.execute(
            select(Bill)
            .where(
                Bill.business_id == business_id,
                Bill.buyer_id == party.id,
                Bill.is_voided.is_(False),
            )
            .order_by(Bill.bill_date.asc(), Bill.bill_number.asc())
        ).scalars()
    )

    due_lines: list[dict] = []
    total_collectible = 0
    total_disputed = 0

    for bill in bills:
        buckets = compute_bill_buckets(db, business_id, bill)
        if buckets["collectible_paise"] > 0:
            total_collectible += buckets["collectible_paise"]
            due_lines.append(
                {
                    "bill_number": bill.bill_number,
                    "bill_date": format_date_dd_mmm_yyyy(bill.bill_date),
                    "collectible_paise": buckets["collectible_paise"],
                }
            )
        total_disputed += buckets["disputed_paise"]

    lang = (language or party.preferred_language or "en").lower()
    if lang not in ("en", "hi", "gu"):
        lang = "en"

    greeting_name = party.contact_person or party.name

    if lang == "hi":
        lines = [
            f"नमस्ते {greeting_name} जी,",
            f"{business.name} की ओर से विनम्र स्मरणपत्र। नीचे बकाया बिलों का विवरण है:",
            "",
        ]
        for item in due_lines:
            lines.append(
                f"• बिल {item['bill_number']} ({item['bill_date']}): {format_inr(item['collectible_paise'])}"
            )
        if not due_lines:
            lines.append("• अभी कोई देय बिल नहीं है।")
        lines.append("")
        lines.append(f"कुल देय राशि: {format_inr(total_collectible)}")
        if total_disputed > 0:
            lines.append(
                f"नोट: विवादित राशि {format_inr(total_disputed)} अलग से समीक्षाधीन है और कुल देय में शामिल नहीं है।"
            )
        lines.append("")
        lines.append("कृपया सुविधा अनुसार भुगतान करें। धन्यवाद।")
    elif lang == "gu":
        lines = [
            f"નમસ્તે {greeting_name},",
            f"{business.name} તરફથી નમ્ર યાદ. નીચે બાકી બિલોની વિગત છે:",
            "",
        ]
        for item in due_lines:
            lines.append(
                f"• બિલ {item['bill_number']} ({item['bill_date']}): {format_inr(item['collectible_paise'])}"
            )
        if not due_lines:
            lines.append("• હાલમાં કોઈ ચૂકવવાપાત્ર બિલ નથી.")
        lines.append("")
        lines.append(f"કુલ ચૂકવવાપાત્ર રકમ: {format_inr(total_collectible)}")
        if total_disputed > 0:
            lines.append(
                f"નોંધ: વિવાદિત રકમ {format_inr(total_disputed)} અલગથી વિચારણા હેઠળ છે અને કુલ રકમમાં સામેલ નથી."
            )
        lines.append("")
        lines.append("કૃપા કરીને અનુકૂળતાએ ચુકવણી કરશો. આભાર.")
    else:
        lines = [
            f"Namaste {greeting_name},",
            f"Gentle payment reminder from {business.name}. Below are the pending bill details:",
            "",
        ]
        for item in due_lines:
            lines.append(
                f"• Bill {item['bill_number']} ({item['bill_date']}): {format_inr(item['collectible_paise'])}"
            )
        if not due_lines:
            lines.append("• No collectible bills due currently.")
        lines.append("")
        lines.append(f"Total Due: {format_inr(total_collectible)}")
        if total_disputed > 0:
            lines.append(
                f"Note: Disputed amount of {format_inr(total_disputed)} is under separate review and excluded from Total Due."
            )
        lines.append("")
        lines.append("Kindly arrange payment at your earliest convenience. Thank you.")

    message = "\n".join(lines)
    buyer_digits = _digits_for_whatsapp(party.phone)
    broker_digits = _digits_for_whatsapp(broker.phone if broker else None)
    encoded = urllib.parse.quote(message)

    return {
        "party_id": party.id,
        "party_name": party.name,
        "language": lang,
        "buyer_phone": party.phone,
        "broker_name": broker.name if broker else None,
        "broker_phone": broker.phone if broker else None,
        "total_collectible_paise": total_collectible,
        "total_disputed_paise": total_disputed,
        "message": message,
        "buyer_wa_url": f"https://wa.me/{buyer_digits}?text={encoded}" if buyer_digits else "",
        "broker_wa_url": f"https://wa.me/{broker_digits}?text={encoded}" if broker_digits else "",
    }


def log_whatsapp_reminder_opened(
    db: Session,
    actor: User,
    party_id: uuid.UUID,
    recipient: str,
    language: str,
) -> dict:
    business_id = actor.business_id
    party = db.execute(
        select(Party).where(Party.id == party_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if party is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Party not found")

    fu = FollowUp(
        business_id=business_id,
        buyer_id=party.id,
        broker_id=party.primary_broker_id if recipient == "broker" else None,
        assigned_user_id=actor.id,
        follow_up_date=today_ist(),
        channel="whatsapp",
        spoke_to="broker" if recipient == "broker" else "buyer",
        outcome="reminder_opened",
        status="done",
    )
    db.add(fu)
    db.flush()
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="party",
            entity_id=str(party.id),
            action="whatsapp_reminder_opened",
            metadata_json={"recipient": recipient, "language": language},
        )
    )
    db.commit()
    return {"logged": True, "follow_up_id": str(fu.id)}
