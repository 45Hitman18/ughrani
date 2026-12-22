from datetime import date, timedelta
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Business, Cheque, Party
from app.models.base import today_ist
from app.services import call_list_service, job_work_service
from app.services.reminder_service import format_date_dd_mmm_yyyy, format_inr


def build_morning_digest(
    db: Session,
    business_id: uuid.UUID,
    as_of_date: date | None = None,
) -> dict:
    today = as_of_date or today_ist()
    deposit_cutoff = today + timedelta(days=2)

    business = db.execute(
        select(Business).where(Business.id == business_id)
    ).scalar_one()

    # 1. Top 5 calls
    ranked_calls = call_list_service.get_whom_to_call_today(db, business_id, as_of_date=today)
    top_calls = [
        {
            "buyer_id": str(c["buyer_id"]),
            "buyer_name": c["buyer_name"],
            "reason": c["reason"],
            "collectible_paise": c["collectible_paise"],
            "broker_name": c.get("broker_name"),
        }
        for c in ranked_calls[:5]
    ]

    # 2. Cheques due to deposit in 2 days & bounced PDCs needing follow-up
    parties_by_id = {
        p.id: p.name
        for p in db.execute(
            select(Party).where(Party.business_id == business_id)
        ).scalars()
    }
    cheques = list(
        db.execute(
            select(Cheque)
            .where(Cheque.business_id == business_id, Cheque.is_voided.is_(False))
            .order_by(Cheque.cheque_date.asc())
        ).scalars()
    )
    cheques_due_soon = [
        {
            "id": str(c.id),
            "cheque_number": c.cheque_number,
            "buyer_name": parties_by_id.get(c.buyer_id, "Buyer"),
            "amount_paise": c.amount_paise,
            "cheque_date": format_date_dd_mmm_yyyy(c.cheque_date),
        }
        for c in cheques
        if c.status == "received" and today <= c.cheque_date <= deposit_cutoff
    ]
    bounced_cheques = [
        {
            "id": str(c.id),
            "cheque_number": c.cheque_number,
            "buyer_name": parties_by_id.get(c.buyer_id, "Buyer"),
            "amount_paise": c.amount_paise,
            "cheque_date": format_date_dd_mmm_yyyy(c.cheque_date),
        }
        for c in cheques
        if c.status == "bounced" and c.follow_up_logged_at is None
    ]

    # 3. Late mill challans
    jw_dash = job_work_service.get_job_work_dashboard(db, business_id)
    late_challans = [
        {
            "id": str(ch["id"]),
            "challan_number": ch["challan_number"],
            "mill_name": ch["mill_name"],
            "pending_qty": str(ch["pending_qty"]),
            "unit": ch["unit"],
            "expected_return_date": ch.get("expected_return_date"),
        }
        for ch in jw_dash.get("late_challans", [])[:5]
    ]

    # Compose WhatsApp-ready summary text
    lines = [
        f"☀️ *Morning Digest — {business.name}*",
        f"Date: {format_date_dd_mmm_yyyy(today)}",
        "",
        f"📞 *Top {len(top_calls)} Calls Today:*",
    ]
    if top_calls:
        for i, c in enumerate(top_calls, start=1):
            lines.append(
                f"{i}. {c['buyer_name']} — {format_inr(c['collectible_paise'])} ({c['reason']})"
            )
    else:
        lines.append("• All clear today!")

    lines.append("")
    lines.append(f"🏦 *Cheques Due to Deposit (Next 2 Days): {len(cheques_due_soon)}*")
    if cheques_due_soon:
        for c in cheques_due_soon:
            lines.append(
                f"• #{c['cheque_number']} {c['buyer_name']} — {format_inr(c['amount_paise'])} ({c['cheque_date']})"
            )
    else:
        lines.append("• None due in the next 2 days.")

    if bounced_cheques:
        lines.append("")
        lines.append(f"⚠️ *Bounced PDCs Needing Follow-Up: {len(bounced_cheques)}*")
        for c in bounced_cheques:
            lines.append(
                f"• #{c['cheque_number']} {c['buyer_name']} — {format_inr(c['amount_paise'])}"
            )

    lines.append("")
    lines.append(f"🧵 *Late Mill Challans: {len(late_challans)}*")
    if late_challans:
        for ch in late_challans:
            lines.append(
                f"• {ch['challan_number']} ({ch['mill_name']}) — {ch['pending_qty']} {ch['unit']} pending"
            )
    else:
        lines.append("• No late challans.")

    return {
        "date": format_date_dd_mmm_yyyy(today),
        "business_name": business.name,
        "top_calls": top_calls,
        "cheques_due_soon": cheques_due_soon,
        "bounced_cheques": bounced_cheques,
        "late_challans": late_challans,
        "text": "\n".join(lines),
    }
