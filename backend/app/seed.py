"""Seed demo textile trading data into the configured database.

Run from backend/:
    python -m app.seed
"""
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import (
    AuditLog,
    Bill,
    Business,
    Challan,
    ChallanReceipt,
    Cheque,
    Dispute,
    FollowUp,
    Party,
    Payment,
    PaymentAllocation,
    ReceiptLine,
    User,
)
from app.models.base import today_ist, utcnow
from app.security import hash_password

DEMO_OWNER_EMAIL = "owner@shreelaxmitextiles.in"
DEMO_MUNIM_EMAIL = "munim@shreelaxmitextiles.in"


def seed_database(db: Session) -> dict[str, int]:
    existing_owner = db.execute(
        select(User).where(User.email == DEMO_OWNER_EMAIL)
    ).scalar_one_or_none()
    if existing_owner is not None:
        return {"skipped": 1}

    today = today_ist()

    business = Business(
        name="Shree Laxmi Textiles",
        city="Surat",
        currency="INR",
        timezone="Asia/Kolkata",
    )
    db.add(business)
    db.flush()

    owner = User(
        business_id=business.id,
        email=DEMO_OWNER_EMAIL,
        full_name="Rajeshbhai Desai",
        phone="9825011001",
        password_hash=hash_password("OwnerPass#2026"),
        role="owner",
        is_active=True,
    )
    munim = User(
        business_id=business.id,
        email=DEMO_MUNIM_EMAIL,
        full_name="Harishbhai Mehta",
        phone="9825011002",
        password_hash=hash_password("MunimPass#2026"),
        role="munim",
        is_active=True,
    )
    db.add_all([owner, munim])
    db.flush()

    # 2 Brokers (dalals)
    brokers = [
        Party(
            business_id=business.id,
            name="Maheshbhai Shah",
            contact_person="Mahesh Bhai",
            party_types=["broker"],
            city="Surat",
            phone="9825100001",
            commission_bps=150,  # 1.50%
            default_credit_days=60,
            preferred_language="gu",
        ),
        Party(
            business_id=business.id,
            name="Ramesh Jain",
            contact_person="Ramesh Ji",
            party_types=["broker"],
            city="Ahmedabad",
            phone="9825100002",
            commission_bps=200,  # 2.00%
            default_credit_days=75,
            preferred_language="hi",
        ),
    ]
    db.add_all(brokers)
    db.flush()

    # 8 Buyers linked to primary brokers
    buyer_specs = [
        ("Shree Radhe Sarees", "Kishore Bhai", "Surat", brokers[0], 10_00_00_000, 60, "gu"),
        ("Meenakshi Prints", "Prakash Patel", "Jetpur", brokers[0], 6_00_00_000, 60, "gu"),
        ("Vardhman Fabrics", "Nitin Shah", "Ahmedabad", brokers[1], 12_00_00_000, 75, "en"),
        ("Mahaveer Suitings", "Suresh Jain", "Bhilwara", brokers[1], 15_00_00_000, 90, "hi"),
        ("Navkar Creation", "Dipak Mehta", "Surat", brokers[0], 8_00_00_000, 45, "gu"),
        ("Ashapura Textile Hub", "Vikram Jadeja", "Ahmedabad", brokers[1], 7_50_00_000, 60, "en"),
        ("Khodiyar Saree Centre", "Bharat Parmar", "Jetpur", brokers[0], 5_00_00_000, 60, "gu"),
        ("Arihant Synthetics", "Manish Agarwal", "Bhilwara", brokers[1], 9_00_00_000, 90, "hi"),
    ]
    buyers: list[Party] = []
    for idx, (name, contact, city, broker, limit_paise, credit_days, lang) in enumerate(
        buyer_specs, start=1
    ):
        buyers.append(
            Party(
                business_id=business.id,
                name=name,
                contact_person=contact,
                party_types=["buyer"],
                primary_broker_id=broker.id,
                city=city,
                phone=f"982520000{idx}",
                credit_limit_paise=limit_paise,
                default_credit_days=credit_days,
                preferred_language=lang,
            )
        )
    db.add_all(buyers)

    # 2 Job-work mills
    mills = [
        Party(
            business_id=business.id,
            name="Ganesh Dyeing Mills",
            contact_person="Ashok Bhai",
            party_types=["job_worker"],
            city="Surat",
            phone="9825300001",
            default_credit_days=30,
            preferred_language="gu",
        ),
        Party(
            business_id=business.id,
            name="Saraswati Process House",
            contact_person="Dinesh Bhai",
            party_types=["job_worker"],
            city="Jetpur",
            phone="9825300002",
            default_credit_days=30,
            preferred_language="hi",
        ),
    ]
    db.add_all(mills)
    db.flush()

    # 30 Bills of mixed ages (from 5 days old to 155 days old)
    transports = ["VRL Logistics", "Mahasagar Transport", "Patel Parcel", "Shree Maruti"]
    age_days_list = [
        155, 148, 139, 132, 126, 121,  # 120+ days
        115, 108, 102, 96, 92, 88,     # 90-120 days
        82, 76, 71, 66, 61, 55,        # 60-90 days
        50, 46, 41, 35, 30, 25,        # 25-50 days
        20, 17, 14, 10, 7, 5,          # fresh
    ]
    amounts_rupees = [
        420000, 185500, 274000, 312800, 96500, 148000,
        225000, 360000, 128400, 410000, 175000, 89000,
        265000, 198000, 340000, 112500, 287000, 154000,
        215000, 138000, 305000, 192000, 245000, 168000,
        118000, 290000, 142000, 375000, 160000, 224000,
    ]

    bills: list[Bill] = []
    for i in range(30):
        buyer = buyers[i % len(buyers)]
        broker_id = buyer.primary_broker_id
        credit_days = buyer.default_credit_days
        bill_date = today - timedelta(days=age_days_list[i])
        due_date = bill_date + timedelta(days=credit_days)

        if due_date < today:
            status = "overdue"
        else:
            status = "open"

        bill = Bill(
            business_id=business.id,
            bill_number=f"SLT-2026-{401 + i}",
            bill_date=bill_date,
            buyer_id=buyer.id,
            broker_id=broker_id,
            amount_paise=amounts_rupees[i] * 100,
            credit_days=credit_days,
            due_date=due_date,
            transport_name=transports[i % len(transports)],
            lr_number=f"LR-{7100 + i}",
            bale_count=(i % 6) + 2,
            status=status,
        )
        db.add(bill)
        bills.append(bill)
    db.flush()

    # Demo Payments & Allocations (plus an unallocated advance)
    # 1. Partial payment on bills[0] (Shree Radhe Sarees, ₹4,20,000 -> paid ₹1,20,000)
    p1 = Payment(
        business_id=business.id,
        buyer_id=bills[0].buyer_id,
        payment_date=today - timedelta(days=3),
        amount_paise=1_20_000_00,
        mode="rtgs_neft",
        reference_number="UTR-2026-88412",
    )
    db.add(p1)
    db.flush()
    db.add(
        PaymentAllocation(
            business_id=business.id,
            payment_id=p1.id,
            bill_id=bills[0].id,
            amount_paise=1_20_000_00,
        )
    )
    bills[0].status = "part_paid"

    # 2. Full payment on bills[11] (₹89,000) + ₹25,000 unallocated advance
    p2 = Payment(
        business_id=business.id,
        buyer_id=bills[11].buyer_id,
        payment_date=today - timedelta(days=1),
        amount_paise=1_14_000_00,
        mode="upi",
        reference_number="UPI-44109822",
    )
    db.add(p2)
    db.flush()
    db.add(
        PaymentAllocation(
            business_id=business.id,
            payment_id=p2.id,
            bill_id=bills[11].id,
            amount_paise=89_000_00,
        )
    )
    bills[11].status = "paid"

    # 3. Full angadia payment on bills[24] (₹1,18,000)
    p3 = Payment(
        business_id=business.id,
        buyer_id=bills[24].buyer_id,
        payment_date=today,
        amount_paise=1_18_000_00,
        mode="angadia",
        reference_number="ANG-771",
    )
    db.add(p3)
    db.flush()
    db.add(
        PaymentAllocation(
            business_id=business.id,
            payment_id=p3.id,
            bill_id=bills[24].id,
            amount_paise=1_18_000_00,
        )
    )
    bills[24].status = "paid"

    # 4. Cleared cheque payment on bills[20] (₹1,50,000 partial)
    p4 = Payment(
        business_id=business.id,
        buyer_id=bills[20].buyer_id,
        payment_date=today - timedelta(days=4),
        amount_paise=1_50_000_00,
        mode="cheque",
        reference_number="402101",
    )
    db.add(p4)
    db.flush()
    db.add(
        PaymentAllocation(
            business_id=business.id,
            payment_id=p4.id,
            bill_id=bills[20].id,
            amount_paise=1_50_000_00,
        )
    )
    bills[20].status = "part_paid"

    # Demo Disputes (open + partially settled)
    db.add_all(
        [
            Dispute(
                business_id=business.id,
                bill_id=bills[1].id,
                raised_date=today - timedelta(days=12),
                reason_code="shade_variation",
                reason="Saree border shade darker than sample card",
                disputed_amount_paise=25_000_00,
                settled_amount_paise=5_000_00,
                rejected_amount_paise=0,
                status="open",
            ),
            Dispute(
                business_id=business.id,
                bill_id=bills[2].id,
                raised_date=today - timedelta(days=6),
                reason_code="meter_shortage",
                reason="Short by 140 meters on bale #3",
                disputed_amount_paise=18_500_00,
                settled_amount_paise=0,
                rejected_amount_paise=0,
                status="open",
            ),
        ]
    )

    # Demo Cheques (due soon, week, month, bounced alert, cleared)
    db.add_all(
        [
            Cheque(
                business_id=business.id,
                buyer_id=buyers[0].id,
                cheque_number="402189",
                bank_name="HDFC Bank, Ring Road",
                cheque_date=today + timedelta(days=1),  # due_soon!
                amount_paise=1_00_000_00,
                linked_bill_ids=[str(bills[0].id)],
                status="received",
            ),
            Cheque(
                business_id=business.id,
                buyer_id=buyers[2].id,
                cheque_number="402195",
                bank_name="ICICI Bank, CG Road",
                cheque_date=today + timedelta(days=4),
                amount_paise=1_25_000_00,
                linked_bill_ids=[str(bills[2].id)],
                status="received",
            ),
            Cheque(
                business_id=business.id,
                buyer_id=buyers[3].id,
                cheque_number="501222",
                bank_name="SBI, Bhilwara Main",
                cheque_date=today + timedelta(days=11),
                amount_paise=1_80_000_00,
                linked_bill_ids=[str(bills[3].id)],
                status="deposited",
            ),
            Cheque(
                business_id=business.id,
                buyer_id=buyers[1].id,
                cheque_number="309811",
                bank_name="Kotak Mahindra Bank",
                cheque_date=today - timedelta(days=5),
                amount_paise=85_000_00,
                linked_bill_ids=[str(bills[1].id)],
                status="bounced",
                bounced_reason="Insufficient funds",
                follow_up_logged_at=None,  # triggers persistent red alert!
            ),
            Cheque(
                business_id=business.id,
                buyer_id=bills[20].buyer_id,
                payment_id=p4.id,
                cheque_number="402101",
                bank_name="Axis Bank, Surat",
                cheque_date=today - timedelta(days=6),
                amount_paise=1_50_000_00,
                linked_bill_ids=[str(bills[20].id)],
                status="cleared",
            ),
        ]
    )

    # Demo Follow-ups / Promises (powers Whom to Call Today ranking)
    db.add_all(
        [
            FollowUp(
                business_id=business.id,
                buyer_id=buyers[0].id,
                broker_id=buyers[0].primary_broker_id,
                assigned_user_id=owner.id,
                follow_up_date=today - timedelta(days=7),
                channel="call",
                spoke_to="buyer",
                outcome="promised",
                promised_amount_paise=2_00_000_00,  # paid only ₹1,20,000 -> broken promise!
                promised_date=today - timedelta(days=2),
                status="done",
            ),
            FollowUp(
                business_id=business.id,
                buyer_id=buyers[3].id,
                broker_id=buyers[3].primary_broker_id,
                assigned_user_id=owner.id,
                follow_up_date=today - timedelta(days=4),
                channel="broker",
                spoke_to="broker",
                outcome="promised",
                promised_amount_paise=1_00_000_00,  # ₹0 paid -> broken promise!
                promised_date=today - timedelta(days=1),
                status="done",
            ),
            FollowUp(
                business_id=business.id,
                buyer_id=buyers[5].id,
                assigned_user_id=munim.id,
                follow_up_date=today - timedelta(days=3),
                channel="call",
                spoke_to="buyer",
                outcome="no_answer",
                next_follow_up_date=today,  # scheduled for today!
                status="done",
            ),
        ]
    )

    # Demo Job-Work Challans + Multi-challan Inward Receipt
    c_open = Challan(
        business_id=business.id,
        challan_number="DC-201",
        challan_date=today - timedelta(days=2),
        job_worker_id=mills[0].id,
        process="bleaching",
        unit="meters",
        lot_number="LOT-110",
        sent_meters=Decimal("1000.000"),
        rate_per_unit_paise=900,  # ₹9/m
        expected_shrinkage_pct=Decimal("3.50"),
        expected_return_date=today + timedelta(days=6),
        status="open",
    )
    c_late = Challan(
        business_id=business.id,
        challan_number="DC-202",
        challan_date=today - timedelta(days=14),
        job_worker_id=mills[1].id,
        process="printing",
        unit="meters",
        lot_number="LOT-112",
        sent_meters=Decimal("1500.000"),
        rate_per_unit_paise=1800,  # ₹18/m
        expected_shrinkage_pct=Decimal("5.00"),
        expected_return_date=today - timedelta(days=4),  # late!
        status="open",
    )
    c_partial = Challan(
        business_id=business.id,
        challan_number="DC-203",
        challan_date=today - timedelta(days=8),
        job_worker_id=mills[0].id,
        process="dyeing",
        unit="meters",
        lot_number="LOT-115",
        sent_meters=Decimal("1200.000"),
        rate_per_unit_paise=1200,  # ₹12/m
        expected_shrinkage_pct=Decimal("4.50"),
        expected_return_date=today + timedelta(days=2),
        status="partial",
    )
    c_closed_ok = Challan(
        business_id=business.id,
        challan_number="DC-198",
        challan_date=today - timedelta(days=20),
        job_worker_id=mills[0].id,
        process="dyeing",
        unit="meters",
        lot_number="LOT-101",
        sent_meters=Decimal("1000.000"),
        rate_per_unit_paise=1200,
        expected_shrinkage_pct=Decimal("4.50"),
        expected_return_date=today - timedelta(days=10),
        actual_shrinkage_pct=Decimal("4.50"),
        shortage_qty=Decimal("0.000"),
        closed_at=utcnow(),
        status="closed",
    )
    c_closed_high = Challan(
        business_id=business.id,
        challan_number="DC-199",
        challan_date=today - timedelta(days=18),
        job_worker_id=mills[0].id,
        process="dyeing",
        unit="meters",
        lot_number="LOT-104",
        sent_meters=Decimal("1000.000"),
        rate_per_unit_paise=1200,
        expected_shrinkage_pct=Decimal("4.50"),
        expected_return_date=today - timedelta(days=8),
        actual_shrinkage_pct=Decimal("12.00"),
        shortage_qty=Decimal("75.000"),
        closed_at=utcnow(),
        status="closed",
    )
    db.add_all([c_open, c_late, c_partial, c_closed_ok, c_closed_high])
    db.flush()

    receipt = ChallanReceipt(
        business_id=business.id,
        challan_id=None,  # spans multiple challans
        job_worker_id=mills[0].id,
        receipt_number="GRN-501",
        receipt_date=today - timedelta(days=1),
        notes="Combined mill delivery for LOT-101, LOT-104, LOT-115",
    )
    db.add(receipt)
    db.flush()
    db.add_all(
        [
            ReceiptLine(
                business_id=business.id,
                receipt_id=receipt.id,
                challan_id=c_partial.id,
                lot_number="LOT-115",
                colour="Cobalt Blue",
                received_meters=Decimal("600.000"),
                damaged_meters=Decimal("20.000"),
            ),
            ReceiptLine(
                business_id=business.id,
                receipt_id=receipt.id,
                challan_id=c_closed_ok.id,
                lot_number="LOT-101",
                colour="Ivory",
                received_meters=Decimal("955.000"),
                damaged_meters=Decimal("0.000"),
            ),
            ReceiptLine(
                business_id=business.id,
                receipt_id=receipt.id,
                challan_id=c_closed_high.id,
                lot_number="LOT-104",
                colour="Maroon",
                received_meters=Decimal("870.000"),
                damaged_meters=Decimal("10.000"),
            ),
        ]
    )

    db.add(
        AuditLog(
            business_id=business.id,
            actor_user_id=owner.id,
            entity_type="business",
            entity_id=str(business.id),
            action="seed",
            metadata_json={"brokers": 2, "buyers": 8, "mills": 2, "bills": 30},
        )
    )
    db.commit()
    return {"brokers": 2, "buyers": 8, "mills": 2, "bills": 30}


def main() -> None:
    db = SessionLocal()
    try:
        result = seed_database(db)
        print(f"Seed complete: {result}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
