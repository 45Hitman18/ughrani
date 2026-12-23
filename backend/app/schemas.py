from datetime import date, datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

PartyType = Literal["buyer", "broker", "job_worker"]
LanguageCode = Literal["en", "hi", "gu"]


class SignupRequest(BaseModel):
    business_name: str = Field(min_length=2, max_length=200)
    city: str | None = Field(default=None, max_length=80)
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(min_length=5, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class AddMunimRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(min_length=5, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    password: str = Field(min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=20)
    business_name: str | None = Field(default=None, min_length=2, max_length=200)
    business_city: str | None = Field(default=None, max_length=80)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class UserStatusUpdateRequest(BaseModel):
    is_active: bool
    reason: str | None = Field(default=None, max_length=240)


class ProfileResponse(BaseModel):
    user: "UserResponse"
    business_name: str
    business_city: str | None
    timezone: str
    currency: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    role: str
    is_active: bool


class PartyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    contact_person: str | None = Field(default=None, max_length=160)
    party_types: list[PartyType] = Field(min_length=1)
    primary_broker_id: uuid.UUID | None = None
    city: str | None = Field(default=None, max_length=80)
    phone: str | None = Field(default=None, max_length=20)
    gstin: str | None = Field(default=None, max_length=20)
    credit_limit_paise: int | None = Field(default=None, ge=0)
    default_credit_days: int = Field(default=60, ge=0, le=365)
    commission_bps: int | None = Field(default=None, ge=0, le=10000)
    preferred_language: LanguageCode = "en"
    notes: str | None = None

    @field_validator("party_types")
    @classmethod
    def deduplicate_types(cls, values: list[PartyType]) -> list[PartyType]:
        return list(dict.fromkeys(values))


class PartyUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    contact_person: str | None = Field(default=None, max_length=160)
    party_types: list[PartyType] | None = Field(default=None, min_length=1)
    primary_broker_id: uuid.UUID | None = None
    city: str | None = Field(default=None, max_length=80)
    phone: str | None = Field(default=None, max_length=20)
    gstin: str | None = Field(default=None, max_length=20)
    default_credit_days: int | None = Field(default=None, ge=0, le=365)
    commission_bps: int | None = Field(default=None, ge=0, le=10000)
    preferred_language: LanguageCode | None = None
    notes: str | None = None


class CreditLimitUpdateRequest(BaseModel):
    credit_limit_paise: int | None = Field(ge=0)
    reason: str | None = Field(default=None, max_length=500)


class PartyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    name: str
    contact_person: str | None
    party_types: list[str]
    primary_broker_id: uuid.UUID | None
    city: str | None
    phone: str | None
    gstin: str | None
    credit_limit_paise: int | None
    default_credit_days: int
    commission_bps: int | None
    preferred_language: str
    notes: str | None
    is_voided: bool


class PartyDuplicateWarning(BaseModel):
    id: uuid.UUID
    name: str
    phone: str | None
    city: str | None
    matched_on: list[str]


class PartySummaryResponse(BaseModel):
    party_id: uuid.UUID
    outstanding_paise: int
    overdue_paise: int
    paid_paise: int = 0
    collectible_paise: int = 0
    disputed_paise: int
    discounted_paise: int = 0
    bills_count: int


class BillWarning(BaseModel):
    code: Literal["overdue_75_plus", "credit_limit_exceeded"]
    message: str
    details: dict = Field(default_factory=dict)


class BillWarningCheckRequest(BaseModel):
    buyer_id: uuid.UUID
    amount_paise: int = Field(gt=0)


class BillWarningCheckResponse(BaseModel):
    warnings: list[BillWarning]
    outstanding_paise: int
    credit_limit_paise: int | None
    projected_outstanding_paise: int
    max_overdue_days: int


class BillCreateRequest(BaseModel):
    bill_number: str = Field(min_length=1, max_length=64)
    bill_date: date
    buyer_id: uuid.UUID
    broker_id: uuid.UUID | None = None
    amount_paise: int = Field(gt=0)
    credit_days: int = Field(ge=0, le=365)
    transport_name: str | None = Field(default=None, max_length=160)
    lr_number: str | None = Field(default=None, max_length=64)
    bale_count: int | None = Field(default=None, ge=0)
    notes: str | None = None
    override_warnings: bool = False
    override_reason: str | None = Field(default=None, max_length=500)


class BillUpdateRequest(BaseModel):
    bill_date: date | None = None
    broker_id: uuid.UUID | None = None
    amount_paise: int | None = Field(default=None, gt=0)
    credit_days: int | None = Field(default=None, ge=0, le=365)
    transport_name: str | None = Field(default=None, max_length=160)
    lr_number: str | None = Field(default=None, max_length=64)
    bale_count: int | None = Field(default=None, ge=0)
    notes: str | None = None


class VoidRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class BillResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    bill_number: str
    bill_date: date
    buyer_id: uuid.UUID
    broker_id: uuid.UUID | None
    amount_paise: int
    credit_days: int
    due_date: date
    transport_name: str | None
    lr_number: str | None
    bale_count: int | None
    notes: str | None = None
    status: str
    has_open_dispute: bool = False
    is_voided: bool
    voided_at: datetime | None
    voided_reason: str | None


PaymentMode = Literal["rtgs_neft", "upi", "cash", "angadia"]


class AllocationInput(BaseModel):
    bill_id: uuid.UUID
    amount_paise: int = Field(ge=0)
    katauti_paise: int = Field(default=0, ge=0)


class AllocationPreviewRequest(BaseModel):
    buyer_id: uuid.UUID
    amount_paise: int = Field(gt=0)
    katauti_paise: int = Field(default=0, ge=0)


class AllocationPreviewItem(BaseModel):
    bill_id: uuid.UUID
    bill_number: str
    bill_date: date
    due_date: date
    bill_amount_paise: int
    balance_before_paise: int
    allocated_paise: int
    katauti_paise: int = 0
    balance_after_paise: int


class AllocationPreviewResponse(BaseModel):
    buyer_id: uuid.UUID
    amount_paise: int
    katauti_paise: int = 0
    total_allocated_paise: int
    total_katauti_allocated_paise: int = 0
    unallocated_advance_paise: int
    allocations: list[AllocationPreviewItem]


class PaymentCreateRequest(BaseModel):
    buyer_id: uuid.UUID
    payment_date: date
    amount_paise: int = Field(gt=0)
    katauti_paise: int = Field(default=0, ge=0)
    mode: PaymentMode
    reference_number: str | None = Field(default=None, max_length=80)
    notes: str | None = None
    # None => auto-allocate oldest open bills first; list => manual split
    allocations: list[AllocationInput] | None = None


class ApplyAdvanceRequest(BaseModel):
    allocations: list[AllocationInput] = Field(min_length=1)


class PaymentAllocationResponse(BaseModel):
    id: uuid.UUID
    bill_id: uuid.UUID
    bill_number: str
    amount_paise: int
    katauti_paise: int = 0
    is_voided: bool


class PaymentResponse(BaseModel):
    id: uuid.UUID
    business_id: uuid.UUID
    buyer_id: uuid.UUID
    payment_date: date
    amount_paise: int
    katauti_paise: int = 0
    allocated_paise: int
    unallocated_advance_paise: int
    mode: str
    reference_number: str | None
    notes: str | None
    is_voided: bool
    voided_at: datetime | None
    voided_reason: str | None
    allocations: list[PaymentAllocationResponse]


class BrokerPayoutCreateRequest(BaseModel):
    payout_date: date
    amount_paise: int = Field(gt=0)
    mode: PaymentMode = "rtgs_neft"
    reference_number: str | None = Field(default=None, max_length=80)
    notes: str | None = None


DisputeReasonCode = Literal[
    "shade_variation",
    "meter_shortage",
    "late_delivery",
    "damage",
    "other",
]
DisputeResolution = Literal["settled", "rejected"]


class BillBucketsResponse(BaseModel):
    bill_amount_paise: int
    paid_paise: int
    collectible_paise: int
    disputed_paise: int
    discounted_paise: int


class DisputeCreateRequest(BaseModel):
    amount_paise: int = Field(gt=0)
    reason_code: DisputeReasonCode
    note: str | None = Field(default=None, max_length=1000)
    raised_date: date


class DisputeResolveRequest(BaseModel):
    resolution: DisputeResolution
    amount_paise: int = Field(gt=0)
    notes: str | None = Field(default=None, max_length=1000)


class DisputeResponse(BaseModel):
    id: uuid.UUID
    business_id: uuid.UUID
    bill_id: uuid.UUID
    raised_date: date
    reason_code: str
    note: str
    disputed_amount_paise: int
    settled_amount_paise: int
    rejected_amount_paise: int
    remaining_disputed_paise: int
    status: str
    resolution_notes: str | None
    resolved_at: datetime | None
    is_voided: bool
    voided_reason: str | None


ChequeTargetStatus = Literal["deposited", "cleared", "bounced", "cancelled"]
FollowUpChannel = Literal["call", "whatsapp", "visit", "broker"]


class ChequeCreateRequest(BaseModel):
    buyer_id: uuid.UUID
    cheque_number: str = Field(min_length=1, max_length=40)
    bank_name: str = Field(min_length=1, max_length=120)
    amount_paise: int = Field(gt=0)
    cheque_date: date
    linked_bill_ids: list[uuid.UUID] = Field(default_factory=list)
    notes: str | None = None


class ChequeTransitionRequest(BaseModel):
    status: ChequeTargetStatus
    reason: str | None = Field(default=None, max_length=500)


class ChequeFollowUpRequest(BaseModel):
    channel: FollowUpChannel = "call"
    outcome: str = Field(min_length=2, max_length=500)
    next_follow_up_date: date | None = None


class ChequeResponse(BaseModel):
    id: uuid.UUID
    business_id: uuid.UUID
    buyer_id: uuid.UUID
    payment_id: uuid.UUID | None
    cheque_number: str
    bank_name: str
    cheque_date: date
    amount_paise: int
    linked_bill_ids: list[str]
    status: str
    bounced_reason: str | None
    follow_up_logged_at: datetime | None
    due_soon: bool
    needs_follow_up: bool
    notes: str | None
    is_voided: bool


CallSpokeTo = Literal["buyer", "broker"]
CallOutcome = Literal["promised", "dispute", "no_answer"]


class LogCallRequest(BaseModel):
    buyer_id: uuid.UUID
    spoke_to: CallSpokeTo
    outcome: CallOutcome
    promised_amount_paise: int | None = Field(default=None, gt=0)
    promised_date: date | None = None
    next_follow_up_date: date | None = None


class FollowUpResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    buyer_id: uuid.UUID
    spoke_to: str
    outcome: str | None
    promised_amount_paise: int | None
    promised_date: date | None
    follow_up_date: date
    next_follow_up_date: date | None


class CallListItemResponse(BaseModel):
    buyer_id: uuid.UUID
    buyer_name: str
    buyer_phone: str | None
    buyer_city: str | None
    broker_id: uuid.UUID | None
    broker_name: str | None
    broker_phone: str | None
    collectible_paise: int
    oldest_unpaid_days: int
    rank_tier: str
    reason: str
    is_broken_promise: bool
    follow_up_today: bool
    last_promise_amount_paise: int | None
    last_promise_date: date | None


class WhatsAppReminderResponse(BaseModel):
    party_id: uuid.UUID
    party_name: str
    language: str
    buyer_phone: str | None
    broker_name: str | None
    broker_phone: str | None
    total_collectible_paise: int
    total_disputed_paise: int
    message: str
    buyer_wa_url: str
    broker_wa_url: str


class WhatsAppLogRequest(BaseModel):
    recipient: Literal["buyer", "broker"] = "buyer"
    language: LanguageCode = "en"


JobWorkProcess = Literal["bleaching", "dyeing", "printing", "embroidery", "stitching"]
JobWorkUnit = Literal["meters", "kg"]


class ChallanCreateRequest(BaseModel):
    challan_number: str = Field(min_length=1, max_length=64)
    challan_date: date
    job_worker_id: uuid.UUID
    process: JobWorkProcess
    unit: JobWorkUnit = "meters"
    sent_qty: str = Field(min_length=1, max_length=24)
    lot_number: str | None = Field(default=None, max_length=64)
    rate_per_unit_paise: int = Field(ge=0)
    allowed_shrinkage_pct: str | None = None
    expected_return_date: date | None = None
    notes: str | None = None


class ReceiptLineInput(BaseModel):
    challan_id: uuid.UUID
    lot_number: str | None = Field(default=None, max_length=64)
    colour: str | None = Field(default=None, max_length=64)
    fresh_qty: str = Field(default="0", max_length=24)
    damaged_qty: str = Field(default="0", max_length=24)
    notes: str | None = None


class ChallanReceiptCreateRequest(BaseModel):
    receipt_number: str = Field(min_length=1, max_length=64)
    receipt_date: date
    lines: list[ReceiptLineInput] = Field(min_length=1)
    notes: str | None = None
    owner_confirm_over_receipt: bool = False
