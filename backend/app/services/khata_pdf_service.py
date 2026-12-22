from datetime import date
import io
import os
import uuid

from fastapi import HTTPException, status
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Bill, Business, Dispute, Party, Payment
from app.models.base import today_ist
from app.services.dispute_service import compute_bill_buckets
from app.services.reminder_service import format_date_dd_mmm_yyyy, format_inr

_FONT_REGULAR = "UghraniUnicode"
_FONT_BOLD = "UghraniUnicodeBold"
_FONTS_REGISTERED = False


def _ensure_fonts() -> tuple[str, str]:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return _FONT_REGULAR, _FONT_BOLD

    candidates_regular = [
        (r"C:\Windows\Fonts\Nirmala.ttc", 0),
        ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", None),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", None),
    ]
    candidates_bold = [
        (r"C:\Windows\Fonts\Nirmala.ttc", 1),
        ("/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", None),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", None),
    ]

    reg_loaded = False
    for path, subfont in candidates_regular:
        if os.path.exists(path):
            try:
                if subfont is not None:
                    pdfmetrics.registerFont(TTFont(_FONT_REGULAR, path, subfontIndex=subfont))
                else:
                    pdfmetrics.registerFont(TTFont(_FONT_REGULAR, path))
                reg_loaded = True
                break
            except Exception:
                continue

    bold_loaded = False
    if reg_loaded:
        for path, subfont in candidates_bold:
            if os.path.exists(path):
                try:
                    if subfont is not None:
                        pdfmetrics.registerFont(TTFont(_FONT_BOLD, path, subfontIndex=subfont))
                    else:
                        pdfmetrics.registerFont(TTFont(_FONT_BOLD, path))
                    bold_loaded = True
                    break
                except Exception:
                    continue

    _FONTS_REGISTERED = True
    if not reg_loaded:
        return "Helvetica", "Helvetica-Bold"
    return _FONT_REGULAR, (_FONT_BOLD if bold_loaded else _FONT_REGULAR)


def build_khata_entries(
    db: Session,
    business_id: uuid.UUID,
    party_id: uuid.UUID,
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
    payments = list(
        db.execute(
            select(Payment)
            .where(
                Payment.business_id == business_id,
                Payment.buyer_id == party.id,
                Payment.is_voided.is_(False),
            )
            .order_by(Payment.payment_date.asc(), Payment.created_at.asc())
        ).scalars()
    )
    bill_ids = [b.id for b in bills]
    disputes: list[Dispute] = []
    if bill_ids:
        disputes = list(
            db.execute(
                select(Dispute)
                .where(
                    Dispute.business_id == business_id,
                    Dispute.bill_id.in_(bill_ids),
                    Dispute.is_voided.is_(False),
                )
                .order_by(Dispute.raised_date.asc(), Dispute.created_at.asc())
            ).scalars()
        )
    bills_by_id = {b.id: b for b in bills}

    raw_events: list[tuple[date, int, dict]] = []
    for b in bills:
        raw_events.append(
            (
                b.bill_date,
                0,
                {
                    "date": b.bill_date,
                    "label": f"Bill {b.bill_number}" + (f" (LR {b.lr_number})" if b.lr_number else ""),
                    "debit_paise": b.amount_paise,
                    "credit_paise": 0,
                },
            )
        )
    for p in payments:
        mode_lbl = p.mode.replace("_", "/").upper()
        ref = f" · {p.reference_number}" if p.reference_number else ""
        raw_events.append(
            (
                p.payment_date,
                1,
                {
                    "date": p.payment_date,
                    "label": f"Payment ({mode_lbl}{ref})",
                    "debit_paise": 0,
                    "credit_paise": p.amount_paise,
                },
            )
        )
    for d in disputes:
        b_num = bills_by_id[d.bill_id].bill_number if d.bill_id in bills_by_id else ""
        if d.settled_amount_paise > 0:
            raw_events.append(
                (
                    d.raised_date,
                    2,
                    {
                        "date": d.raised_date,
                        "label": f"Dispute Settled/Discount ({b_num} · {d.reason_code.replace('_', ' ')})",
                        "debit_paise": 0,
                        "credit_paise": d.settled_amount_paise,
                    },
                )
            )
        open_rem = max(
            d.disputed_amount_paise - d.settled_amount_paise - d.rejected_amount_paise, 0
        )
        if d.status == "open" and open_rem > 0:
            raw_events.append(
                (
                    d.raised_date,
                    3,
                    {
                        "date": d.raised_date,
                        "label": f"Open Dispute ({b_num}): {format_inr(open_rem)} — {d.reason}",
                        "debit_paise": 0,
                        "credit_paise": 0,
                    },
                )
            )

    raw_events.sort(key=lambda item: (item[0], item[1]))

    running = 0
    entries: list[dict] = []
    for _, __, ev in raw_events:
        running += ev["debit_paise"] - ev["credit_paise"]
        entries.append({**ev, "balance_paise": running})

    paid_total = 0
    collectible_total = 0
    disputed_total = 0
    discounted_total = 0
    for b in bills:
        buckets = compute_bill_buckets(db, business_id, b)
        paid_total += buckets["paid_paise"]
        collectible_total += buckets["collectible_paise"]
        disputed_total += buckets["disputed_paise"]
        discounted_total += buckets["discounted_paise"]

    return {
        "business": business,
        "party": party,
        "broker": broker,
        "entries": entries,
        "summary": {
            "total_billed_paise": sum(b.amount_paise for b in bills),
            "paid_paise": paid_total,
            "discounted_paise": discounted_total,
            "disputed_paise": disputed_total,
            "collectible_paise": collectible_total,
            "closing_balance_paise": running,
        },
    }


def generate_khata_pdf(
    db: Session,
    business_id: uuid.UUID,
    party_id: uuid.UUID,
) -> tuple[bytes, str]:
    data = build_khata_entries(db, business_id, party_id)
    business: Business = data["business"]
    party: Party = data["party"]
    broker: Party | None = data["broker"]
    entries: list[dict] = data["entries"]
    summary: dict[str, int] = data["summary"]

    font_reg, font_bold = _ensure_fonts()
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4

    ink = colors.HexColor("#141414")
    muted = colors.HexColor("#6D6A63")
    cobalt = colors.HexColor("#1F3FB0")
    paper = colors.HexColor("#F4F2ED")
    rule = colors.HexColor("#141414")

    margin = 16 * mm
    y = height - margin

    def draw_header() -> float:
        cur_y = height - margin
        c.setFillColor(cobalt)
        c.setFont(font_bold, 18)
        c.drawString(margin, cur_y, business.name)

        c.setFillColor(muted)
        c.setFont(font_reg, 9)
        c.drawRightString(
            width - margin, cur_y, f"Statement Date: {format_date_dd_mmm_yyyy(today_ist())}"
        )

        cur_y -= 6 * mm
        c.setFillColor(muted)
        c.setFont(font_reg, 9)
        c.drawString(margin, cur_y, f"Khata Ledger · {business.city or ''}".strip(" ·"))
        cur_y -= 4 * mm
        c.setStrokeColor(rule)
        c.setLineWidth(0.8)
        c.line(margin, cur_y, width - margin, cur_y)
        return cur_y - 7 * mm

    def draw_table_header(cur_y: float) -> float:
        c.setFillColor(paper)
        c.rect(margin, cur_y - 6 * mm, width - 2 * margin, 7 * mm, stroke=1, fill=1)
        c.setFillColor(ink)
        c.setFont(font_bold, 8)
        c.drawString(margin + 2 * mm, cur_y - 4 * mm, "DATE")
        c.drawString(margin + 28 * mm, cur_y - 4 * mm, "PARTICULARS")
        c.drawRightString(width - margin - 52 * mm, cur_y - 4 * mm, "DEBIT")
        c.drawRightString(width - margin - 27 * mm, cur_y - 4 * mm, "CREDIT")
        c.drawRightString(width - margin - 2 * mm, cur_y - 4 * mm, "BALANCE")
        return cur_y - 10 * mm

    y = draw_header()

    # Party details block
    c.setFillColor(ink)
    c.setFont(font_bold, 13)
    c.drawString(margin, y, party.name)
    y -= 5.5 * mm
    c.setFillColor(muted)
    c.setFont(font_reg, 9)
    meta_parts = [p for p in [party.contact_person, party.city, party.phone] if p]
    if meta_parts:
        c.drawString(margin, y, " · ".join(meta_parts))
        y -= 4.5 * mm
    extra_parts = []
    if party.gstin:
        extra_parts.append(f"GSTIN: {party.gstin}")
    if broker:
        extra_parts.append(f"Broker: {broker.name}")
    if extra_parts:
        c.drawString(margin, y, " · ".join(extra_parts))
        y -= 4.5 * mm
    y -= 4 * mm

    y = draw_table_header(y)

    c.setFont(font_reg, 8.5)
    for ev in entries:
        if y < margin + 35 * mm:
            c.showPage()
            y = draw_header()
            y = draw_table_header(y)
            c.setFont(font_reg, 8.5)

        c.setFillColor(ink)
        c.drawString(margin + 2 * mm, y, format_date_dd_mmm_yyyy(ev["date"]))
        label = str(ev["label"])[:58]
        c.drawString(margin + 28 * mm, y, label)
        if ev["debit_paise"] > 0:
            c.drawRightString(width - margin - 52 * mm, y, format_inr(ev["debit_paise"]))
        if ev["credit_paise"] > 0:
            c.drawRightString(width - margin - 27 * mm, y, format_inr(ev["credit_paise"]))
        c.drawRightString(width - margin - 2 * mm, y, format_inr(ev["balance_paise"]))

        y -= 2 * mm
        c.setStrokeColor(colors.HexColor("#D2CFC7"))
        c.setLineWidth(0.4)
        c.line(margin, y, width - margin, y)
        y -= 4.8 * mm

    if not entries:
        c.setFillColor(muted)
        c.drawString(margin + 2 * mm, y, "No transactions recorded yet.")
        y -= 10 * mm

    # Summary box
    if y < margin + 32 * mm:
        c.showPage()
        y = draw_header()

    y -= 4 * mm
    box_h = 26 * mm
    c.setFillColor(paper)
    c.setStrokeColor(rule)
    c.setLineWidth(0.8)
    c.rect(margin, y - box_h, width - 2 * margin, box_h, stroke=1, fill=1)

    c.setFont(font_reg, 9)
    c.setFillColor(muted)
    row1_y = y - 7 * mm
    row2_y = y - 14 * mm
    row3_y = y - 21 * mm

    c.drawString(margin + 4 * mm, row1_y, f"Total Billed: {format_inr(summary['total_billed_paise'])}")
    c.drawString(margin + 68 * mm, row1_y, f"Total Paid: {format_inr(summary['paid_paise'])}")
    c.drawString(margin + 126 * mm, row1_y, f"Discounted: {format_inr(summary['discounted_paise'])}")

    c.drawString(margin + 4 * mm, row2_y, f"Open Disputed: {format_inr(summary['disputed_paise'])}")
    c.drawString(margin + 68 * mm, row2_y, f"Collectible: {format_inr(summary['collectible_paise'])}")

    c.setFont(font_bold, 11)
    c.setFillColor(ink)
    c.drawString(
        margin + 4 * mm,
        row3_y,
        f"Closing Ledger Balance: {format_inr(summary['closing_balance_paise'])}",
    )

    c.save()
    pdf_bytes = buf.getvalue()
    buf.close()

    safe_name = "".join(ch if ch.isalnum() else "-" for ch in party.name).strip("-") or "party"
    filename = f"khata-{safe_name.lower()}.pdf"
    return pdf_bytes, filename
