import uuid

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Bill, Cheque, Party


def global_search(
    db: Session,
    business_id: uuid.UUID,
    query: str,
    limit: int = 8,
) -> dict:
    q = (query or "").strip()
    if len(q) < 1:
        return {"query": q, "parties": [], "bills": [], "cheques": []}

    like = f"%{q}%"

    parties = list(
        db.execute(
            select(Party)
            .where(
                Party.business_id == business_id,
                Party.is_voided.is_(False),
                or_(
                    Party.name.ilike(like),
                    Party.contact_person.ilike(like),
                    Party.phone.ilike(like),
                    Party.city.ilike(like),
                ),
            )
            .order_by(Party.name.asc())
            .limit(limit)
        ).scalars()
    )

    bills = list(
        db.execute(
            select(Bill)
            .where(
                Bill.business_id == business_id,
                Bill.is_voided.is_(False),
                or_(
                    Bill.bill_number.ilike(like),
                    Bill.lr_number.ilike(like),
                    Bill.transport_name.ilike(like),
                ),
            )
            .order_by(Bill.bill_date.desc())
            .limit(limit)
        ).scalars()
    )

    cheques = list(
        db.execute(
            select(Cheque)
            .where(
                Cheque.business_id == business_id,
                Cheque.is_voided.is_(False),
                or_(
                    Cheque.cheque_number.ilike(like),
                    Cheque.bank_name.ilike(like),
                ),
            )
            .order_by(Cheque.cheque_date.desc())
            .limit(limit)
        ).scalars()
    )

    party_names = {
        p.id: p.name
        for p in db.execute(
            select(Party).where(Party.business_id == business_id)
        ).scalars()
    }

    return {
        "query": q,
        "parties": [
            {
                "id": str(p.id),
                "name": p.name,
                "city": p.city,
                "phone": p.phone,
                "party_types": p.party_types or [],
            }
            for p in parties
        ],
        "bills": [
            {
                "id": str(b.id),
                "bill_number": b.bill_number,
                "lr_number": b.lr_number,
                "buyer_id": str(b.buyer_id),
                "buyer_name": party_names.get(b.buyer_id, "Buyer"),
                "amount_paise": b.amount_paise,
                "status": b.status,
            }
            for b in bills
        ],
        "cheques": [
            {
                "id": str(c.id),
                "cheque_number": c.cheque_number,
                "bank_name": c.bank_name,
                "buyer_id": str(c.buyer_id),
                "buyer_name": party_names.get(c.buyer_id, "Buyer"),
                "amount_paise": c.amount_paise,
                "status": c.status,
            }
            for c in cheques
        ],
    }
