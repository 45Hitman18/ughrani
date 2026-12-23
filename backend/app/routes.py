import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.dependencies import get_current_user, require_owner
from app.models import User
from app.schemas import (
    AddMunimRequest,
    AllocationPreviewRequest,
    AllocationPreviewResponse,
    ApplyAdvanceRequest,
    BillBucketsResponse,
    BillCreateRequest,
    BillResponse,
    BillUpdateRequest,
    BillWarningCheckRequest,
    BillWarningCheckResponse,
    BrokerPayoutCreateRequest,
    CallListItemResponse,
    ChallanCreateRequest,
    ChallanReceiptCreateRequest,
    ChangePasswordRequest,
    ChequeCreateRequest,
    ChequeFollowUpRequest,
    ChequeResponse,
    ChequeTransitionRequest,
    CreditLimitUpdateRequest,
    DisputeCreateRequest,
    DisputeResolveRequest,
    DisputeResponse,
    FollowUpResponse,
    ForgotPasswordRequest,
    LogCallRequest,
    LoginRequest,
    PartyCreateRequest,
    PartyDuplicateWarning,
    PartyResponse,
    PartySummaryResponse,
    PartyUpdateRequest,
    PaymentCreateRequest,
    PaymentResponse,
    ProfileResponse,
    ProfileUpdateRequest,
    ResetPasswordRequest,
    SignupRequest,
    UserResponse,
    UserStatusUpdateRequest,
    VoidRequest,
    WhatsAppLogRequest,
    WhatsAppReminderResponse,
)
from app.security import LoginRateLimiter
from app.services import (
    attachment_service,
    audit_log_service,
    auth_service,
    broker_commission_service,
    broker_portal_service,
    call_list_service,
    cheque_service,
    dashboard_service,
    digest_service,
    dispute_service,
    email_service,
    export_service,
    idempotency,
    import_service,
    job_work_service,
    khata_pdf_service,
    ledger_service,
    payment_service,
    reminder_service,
    search_service,
    share_link_service,
)

router = APIRouter()
login_rate_limiter = LoginRateLimiter(
    max_attempts=settings.login_rate_limit_attempts,
    window_seconds=settings.login_rate_limit_window_seconds,
)


def _set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,  # type: ignore[arg-type]
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )


def _rate_limit_key(request: Request, email: str) -> str:
    client_ip = request.client.host if request.client else "unknown"
    return f"{client_ip}:{auth_service.normalize_email(email)}"


@router.post("/auth/signup", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, response: Response, db: Session = Depends(get_db)) -> User:
    _, owner = auth_service.signup_owner(db, payload)
    raw_token = auth_service.create_session(db, owner)
    _set_session_cookie(response, raw_token)
    return owner


@router.post("/auth/login", response_model=UserResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> User:
    rl_key = _rate_limit_key(request, payload.email)
    if login_rate_limiter.is_limited(rl_key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Try again shortly.",
        )

    user = auth_service.authenticate_user(db, payload.email, payload.password)
    if user is None:
        login_rate_limiter.record_failure(rl_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    login_rate_limiter.clear_key(rl_key)
    raw_token = auth_service.create_session(db, user)
    _set_session_cookie(response, raw_token)
    return user


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> None:
    raw_token = request.cookies.get(settings.session_cookie_name)
    auth_service.revoke_session(db, raw_token)
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,  # type: ignore[arg-type]
    )


@router.get("/auth/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.post("/users/munim", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def add_munim(
    payload: AddMunimRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> User:
    return auth_service.add_munim_user(db, owner, payload)


@router.patch("/users/{user_id}/status", response_model=UserResponse)
def update_user_status(
    user_id: uuid.UUID,
    payload: UserStatusUpdateRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> User:
    return auth_service.set_user_active(
        db=db,
        owner=owner,
        target_user_id=user_id,
        is_active=payload.is_active,
        reason=payload.reason,
    )


@router.get("/profile", response_model=ProfileResponse)
def get_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return auth_service.get_profile(db, current_user)


@router.patch("/profile", response_model=ProfileResponse)
def update_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return auth_service.update_profile(
        db=db,
        user=current_user,
        full_name=payload.full_name,
        phone=payload.phone,
        business_name=payload.business_name,
        business_city=payload.business_city,
    )


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    auth_service.change_password(db, current_user, payload.current_password, payload.new_password)
    return {"changed": True}


@router.post("/auth/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> dict:
    raw_token = auth_service.create_password_reset_token(db, payload.email)
    resp: dict = {
        "message": "If an account exists for that email, a password reset link has been sent.",
    }
    if raw_token is not None:
        email_service.send_password_reset_email(payload.email.strip().lower(), raw_token)
        if settings.app_env == "development":
            resp["dev_reset_token"] = raw_token
    return resp


@router.post("/auth/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
) -> dict:
    auth_service.reset_password_with_token(db, payload.token, payload.new_password)
    return {"reset": True}


@router.get("/audit-logs")
def get_audit_logs(
    entity_type: str | None = None,
    action: str | None = None,
    limit: int = 100,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> list[dict]:
    return audit_log_service.list_audit_logs(
        db, owner.business_id, entity_type=entity_type, action=action, limit=limit
    )


@router.get("/export/csv")
def export_csv_dataset(
    dataset: str = "bills",
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> Response:
    csv_bytes, filename = export_service.export_csv(db, owner.business_id, dataset)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/users", response_model=list[UserResponse])
def list_users(
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return auth_service.list_business_users(db, owner.business_id)


@router.get("/parties", response_model=list[PartyResponse])
def list_parties(
    search: str | None = None,
    party_type: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.list_parties(
        db,
        current_user.business_id,
        search=search,
        party_type=party_type,
    )


@router.get("/parties/check-duplicate", response_model=list[PartyDuplicateWarning])
def check_duplicate_parties(
    name: str | None = None,
    phone: str | None = None,
    exclude_id: uuid.UUID | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.find_duplicate_parties(
        db,
        current_user.business_id,
        name=name,
        phone=phone,
        exclude_id=exclude_id,
    )


@router.post("/parties", response_model=PartyResponse, status_code=status.HTTP_201_CREATED)
def create_party(
    payload: PartyCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.create_party(db, current_user, payload)


@router.get("/parties/{party_id}", response_model=PartyResponse)
def get_party(
    party_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.get_party(db, current_user.business_id, party_id)


@router.get("/parties/{party_id}/summary", response_model=PartySummaryResponse)
def get_party_summary(
    party_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.get_party_summary(db, current_user.business_id, party_id)


@router.get("/parties/{party_id}/history")
def get_party_history(
    party_id: uuid.UUID,
    item_type: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return ledger_service.get_party_history(
        db, current_user.business_id, party_id, item_type=item_type
    )


@router.get("/brokers/{broker_id}/commission")
def get_broker_commission(
    broker_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return broker_commission_service.get_broker_commission_summary(
        db, current_user.business_id, broker_id
    )


@router.post("/brokers/{broker_id}/payouts", status_code=status.HTTP_201_CREATED)
def record_broker_payout(
    broker_id: uuid.UUID,
    payload: BrokerPayoutCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return broker_commission_service.record_broker_payout(
        db=db,
        actor=current_user,
        broker_id=broker_id,
        payout_date=payload.payout_date,
        amount_paise=payload.amount_paise,
        mode=payload.mode,
        reference_number=payload.reference_number,
        notes=payload.notes,
    )


@router.post("/broker-payouts/{payout_id}/void")
def void_broker_payout(
    payout_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> dict:
    return broker_commission_service.void_broker_payout(db, owner, payout_id, payload.reason)


@router.patch("/parties/{party_id}", response_model=PartyResponse)
def update_party(
    party_id: uuid.UUID,
    payload: PartyUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.update_party(db, current_user, party_id, payload)


@router.patch("/parties/{party_id}/credit-limit", response_model=PartyResponse)
def update_party_credit_limit(
    party_id: uuid.UUID,
    payload: CreditLimitUpdateRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return ledger_service.update_credit_limit(db, owner, party_id, payload)


@router.get("/bills", response_model=list[BillResponse])
def list_bills(
    status: str | None = None,
    search: str | None = None,
    fy: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.list_bills(
        db,
        current_user.business_id,
        status_filter=status,
        search=search,
        fy=fy,
    )


@router.post("/bills/check-warnings", response_model=BillWarningCheckResponse)
def check_bill_warnings(
    payload: BillWarningCheckRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.check_bill_warnings(
        db,
        current_user.business_id,
        payload.buyer_id,
        payload.amount_paise,
    )


@router.post("/bills", response_model=BillResponse, status_code=status.HTTP_201_CREATED)
def create_bill(
    payload: BillCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    idem_key = request.headers.get("Idempotency-Key")
    cached = idempotency.get_cached_response(db, current_user.business_id, idem_key)
    if cached is not None:
        return cached
    bill = ledger_service.create_bill(db, current_user, payload)
    result = BillResponse.model_validate(bill).model_dump(mode="json")
    idempotency.save_cached_response(
        db, current_user.business_id, idem_key, "POST", "/bills", 201, result
    )
    return bill


@router.get("/bills/{bill_id}", response_model=BillResponse)
def get_bill(
    bill_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.get_bill(db, current_user.business_id, bill_id)


@router.patch("/bills/{bill_id}", response_model=BillResponse)
def update_bill(
    bill_id: uuid.UUID,
    payload: BillUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ledger_service.update_bill(db, current_user, bill_id, payload)


@router.post("/bills/{bill_id}/void", response_model=BillResponse)
def void_bill(
    bill_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return ledger_service.void_bill(db, owner, bill_id, payload.reason)


@router.get("/export")
def export_all(
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> dict:
    return ledger_service.export_business_data(db, owner)


@router.get("/payments", response_model=list[PaymentResponse])
def list_payments(
    buyer_id: uuid.UUID | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return payment_service.list_payments(db, current_user.business_id, buyer_id=buyer_id)


@router.post("/payments/preview-allocation", response_model=AllocationPreviewResponse)
def preview_payment_allocation(
    payload: AllocationPreviewRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return payment_service.preview_auto_allocation(
        db,
        current_user.business_id,
        payload.buyer_id,
        payload.amount_paise,
        katauti_paise=payload.katauti_paise,
    )


@router.post("/payments", response_model=PaymentResponse, status_code=status.HTTP_201_CREATED)
def receive_payment(
    payload: PaymentCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    idem_key = request.headers.get("Idempotency-Key")
    cached = idempotency.get_cached_response(db, current_user.business_id, idem_key)
    if cached is not None:
        return cached
    alloc_tuples = (
        [(a.bill_id, a.amount_paise, a.katauti_paise) for a in payload.allocations]
        if payload.allocations is not None
        else None
    )
    result = payment_service.receive_payment(
        db=db,
        actor=current_user,
        buyer_id=payload.buyer_id,
        payment_date=payload.payment_date,
        amount_paise=payload.amount_paise,
        katauti_paise=payload.katauti_paise,
        mode=payload.mode,
        reference_number=payload.reference_number,
        notes=payload.notes,
        allocations=alloc_tuples,
    )
    idempotency.save_cached_response(
        db, current_user.business_id, idem_key, "POST", "/payments", 201, result
    )
    return result


@router.post("/payments/{payment_id}/allocate", response_model=PaymentResponse)
def apply_payment_advance(
    payment_id: uuid.UUID,
    payload: ApplyAdvanceRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return payment_service.apply_advance(
        db=db,
        actor=current_user,
        payment_id=payment_id,
        allocations=[(a.bill_id, a.amount_paise, a.katauti_paise) for a in payload.allocations],
    )


@router.post("/payments/{payment_id}/void", response_model=PaymentResponse)
def void_payment(
    payment_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return payment_service.void_payment(db, owner, payment_id, payload.reason)


@router.get("/bills/{bill_id}/buckets", response_model=BillBucketsResponse)
def get_bill_buckets(
    bill_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    bill = ledger_service.get_bill(db, current_user.business_id, bill_id)
    return dispute_service.compute_bill_buckets(db, current_user.business_id, bill)


@router.get("/bills/{bill_id}/disputes", response_model=list[DisputeResponse])
def list_bill_disputes(
    bill_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dispute_service.list_bill_disputes(db, current_user.business_id, bill_id)


@router.post(
    "/bills/{bill_id}/disputes",
    response_model=DisputeResponse,
    status_code=status.HTTP_201_CREATED,
)
def raise_dispute(
    bill_id: uuid.UUID,
    payload: DisputeCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dispute_service.raise_dispute(
        db=db,
        actor=current_user,
        bill_id=bill_id,
        amount_paise=payload.amount_paise,
        reason_code=payload.reason_code,
        note=payload.note,
        raised_date=payload.raised_date,
    )


@router.post("/disputes/{dispute_id}/resolve", response_model=DisputeResponse)
def resolve_dispute(
    dispute_id: uuid.UUID,
    payload: DisputeResolveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dispute_service.resolve_dispute(
        db=db,
        actor=current_user,
        dispute_id=dispute_id,
        resolution=payload.resolution,
        amount_paise=payload.amount_paise,
        notes=payload.notes,
    )


@router.post("/disputes/{dispute_id}/void", response_model=DisputeResponse)
def void_dispute(
    dispute_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return dispute_service.void_dispute(db, owner, dispute_id, payload.reason)


@router.get("/cheques", response_model=list[ChequeResponse])
def list_cheques(
    start_date: str | None = None,
    end_date: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from datetime import date as dt_date

    sd = dt_date.fromisoformat(start_date) if start_date else None
    ed = dt_date.fromisoformat(end_date) if end_date else None
    return cheque_service.list_cheques(db, current_user.business_id, start_date=sd, end_date=ed)


@router.post("/cheques", response_model=ChequeResponse, status_code=status.HTTP_201_CREATED)
def create_cheque(
    payload: ChequeCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    idem_key = request.headers.get("Idempotency-Key")
    cached = idempotency.get_cached_response(db, current_user.business_id, idem_key)
    if cached is not None:
        return cached
    result = cheque_service.create_cheque(
        db=db,
        actor=current_user,
        buyer_id=payload.buyer_id,
        cheque_number=payload.cheque_number,
        bank_name=payload.bank_name,
        amount_paise=payload.amount_paise,
        cheque_date=payload.cheque_date,
        linked_bill_ids=payload.linked_bill_ids,
        notes=payload.notes,
    )
    idempotency.save_cached_response(
        db, current_user.business_id, idem_key, "POST", "/cheques", 201, result
    )
    return result


@router.post("/cheques/{cheque_id}/void", response_model=ChequeResponse)
def void_cheque(
    cheque_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    return cheque_service.void_cheque(db, owner, cheque_id, payload.reason)


@router.post("/cheques/{cheque_id}/transition", response_model=ChequeResponse)
def transition_cheque(
    cheque_id: uuid.UUID,
    payload: ChequeTransitionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return cheque_service.transition_cheque(
        db=db,
        actor=current_user,
        cheque_id=cheque_id,
        target_status=payload.status,
        reason=payload.reason,
    )


@router.post("/cheques/{cheque_id}/follow-up", response_model=ChequeResponse)
def log_cheque_follow_up(
    cheque_id: uuid.UUID,
    payload: ChequeFollowUpRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return cheque_service.log_bounced_cheque_follow_up(
        db=db,
        actor=current_user,
        cheque_id=cheque_id,
        channel=payload.channel,
        outcome=payload.outcome,
        next_follow_up_date=payload.next_follow_up_date,
    )


@router.get("/call-list", response_model=list[CallListItemResponse])
def get_call_list(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return call_list_service.get_whom_to_call_today(db, current_user.business_id)


@router.post("/follow-ups", response_model=FollowUpResponse, status_code=status.HTTP_201_CREATED)
def log_follow_up_call(
    payload: LogCallRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return call_list_service.log_call(
        db=db,
        actor=current_user,
        buyer_id=payload.buyer_id,
        spoke_to=payload.spoke_to,
        outcome=payload.outcome,
        promised_amount_paise=payload.promised_amount_paise,
        promised_date=payload.promised_date,
        next_follow_up_date=payload.next_follow_up_date,
    )


@router.get("/parties/{party_id}/whatsapp-reminder", response_model=WhatsAppReminderResponse)
def get_whatsapp_reminder(
    party_id: uuid.UUID,
    language: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return reminder_service.build_whatsapp_reminder(
        db, current_user.business_id, party_id, language=language
    )


@router.post("/parties/{party_id}/whatsapp-log")
def log_whatsapp_reminder(
    party_id: uuid.UUID,
    payload: WhatsAppLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return reminder_service.log_whatsapp_reminder_opened(
        db=db,
        actor=current_user,
        party_id=party_id,
        recipient=payload.recipient,
        language=payload.language,
    )


@router.get("/dashboard")
def get_dashboard(
    fy: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return dashboard_service.get_dashboard(db, current_user.business_id, fy=fy)


@router.get("/challans")
def list_challans(
    mill_id: uuid.UUID | None = None,
    status: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return job_work_service.list_challans(
        db, current_user.business_id, mill_id=mill_id, status_filter=status
    )


@router.post("/challans", status_code=status.HTTP_201_CREATED)
def create_challan(
    payload: ChallanCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    from decimal import Decimal

    idem_key = request.headers.get("Idempotency-Key")
    cached = idempotency.get_cached_response(db, current_user.business_id, idem_key)
    if cached is not None:
        return cached
    result = job_work_service.create_challan(
        db=db,
        actor=current_user,
        challan_number=payload.challan_number,
        challan_date=payload.challan_date,
        job_worker_id=payload.job_worker_id,
        process=payload.process,
        unit=payload.unit,
        sent_qty=Decimal(payload.sent_qty),
        lot_number=payload.lot_number,
        rate_per_unit_paise=payload.rate_per_unit_paise,
        allowed_shrinkage_pct=(
            Decimal(payload.allowed_shrinkage_pct)
            if payload.allowed_shrinkage_pct is not None and payload.allowed_shrinkage_pct.strip() != ""
            else None
        ),
        expected_return_date=payload.expected_return_date,
        notes=payload.notes,
    )
    idempotency.save_cached_response(
        db, current_user.business_id, idem_key, "POST", "/challans", 201, result
    )
    return result


@router.get("/challan-receipts")
def list_challan_receipts(
    mill_id: uuid.UUID | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return job_work_service.list_challan_receipts(
        db, current_user.business_id, mill_id=mill_id
    )


@router.post("/challan-receipts", status_code=status.HTTP_201_CREATED)
def record_challan_receipt(
    payload: ChallanReceiptCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    from decimal import Decimal

    idem_key = request.headers.get("Idempotency-Key")
    cached = idempotency.get_cached_response(db, current_user.business_id, idem_key)
    if cached is not None:
        return cached
    lines = [
        {
            "challan_id": l.challan_id,
            "lot_number": l.lot_number,
            "colour": l.colour,
            "fresh_qty": Decimal(l.fresh_qty),
            "damaged_qty": Decimal(l.damaged_qty),
            "notes": l.notes,
        }
        for l in payload.lines
    ]
    result = job_work_service.record_inward_receipt(
        db=db,
        actor=current_user,
        receipt_number=payload.receipt_number,
        receipt_date=payload.receipt_date,
        lines=lines,
        notes=payload.notes,
        owner_confirm_over_receipt=payload.owner_confirm_over_receipt,
    )
    idempotency.save_cached_response(
        db, current_user.business_id, idem_key, "POST", "/challan-receipts", 201, result
    )
    return result


@router.post("/challans/{challan_id}/void")
def void_challan(
    challan_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> dict:
    return job_work_service.void_challan(db, owner, challan_id, payload.reason)


@router.post("/challan-receipts/{receipt_id}/void")
def void_challan_receipt(
    receipt_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> dict:
    return job_work_service.void_challan_receipt(db, owner, receipt_id, payload.reason)


@router.post("/challans/{challan_id}/close")
def close_challan(
    challan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return job_work_service.close_challan(db, current_user, challan_id)


@router.get("/job-work/dashboard")
def get_job_work_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return job_work_service.get_job_work_dashboard(db, current_user.business_id)


@router.get("/job-work/mill-statement")
def get_mill_statement(
    mill_id: uuid.UUID,
    year: int,
    month: int,
    shortage_recovery_rate_paise: int = 0,
    damage_recovery_rate_paise: int = 0,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return job_work_service.build_mill_statement(
        db,
        current_user.business_id,
        mill_id,
        year,
        month,
        shortage_recovery_rate_paise,
        damage_recovery_rate_paise,
    )


@router.get("/job-work/mill-statement.pdf")
def download_mill_statement_pdf(
    mill_id: uuid.UUID,
    year: int,
    month: int,
    shortage_recovery_rate_paise: int = 0,
    damage_recovery_rate_paise: int = 0,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    pdf_bytes, filename = job_work_service.generate_mill_statement_pdf(
        db,
        current_user.business_id,
        mill_id,
        year,
        month,
        shortage_recovery_rate_paise,
        damage_recovery_rate_paise,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/parties/{party_id}/khata.pdf")
def download_khata_pdf(
    party_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    pdf_bytes, filename = khata_pdf_service.generate_khata_pdf(
        db, current_user.business_id, party_id
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Photo / PDF Attachments (LR, Bilty, Delivery Challan, Damaged Cloth)
# ---------------------------------------------------------------------------


@router.post("/attachments", status_code=status.HTTP_201_CREATED)
async def upload_attachment(
    entity_type: str = Form(...),
    entity_id: str = Form(...),
    category: str = Form("other"),
    caption: str | None = Form(None),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return await attachment_service.save_attachment(
        db=db,
        actor=current_user,
        entity_type=entity_type,
        entity_id=entity_id,
        category=category,
        caption=caption,
        file=file,
    )


@router.get("/attachments")
def list_attachments(
    entity_type: str,
    entity_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return attachment_service.list_attachments(
        db, current_user.business_id, entity_type, entity_id
    )


@router.get("/attachments/{attachment_id}/file")
def get_attachment_file(
    attachment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    data, content_type, file_name = attachment_service.get_attachment_file(
        db, current_user.business_id, attachment_id
    )
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'inline; filename="{file_name}"'},
    )


@router.post("/attachments/{attachment_id}/void")
def void_attachment(
    attachment_id: uuid.UUID,
    payload: VoidRequest,
    owner: User = Depends(require_owner),
    db: Session = Depends(get_db),
) -> dict:
    return attachment_service.void_attachment(db, owner, attachment_id, payload.reason)


# ---------------------------------------------------------------------------
# Tally Daybook / CSV Import
# ---------------------------------------------------------------------------


@router.get("/import/tally-template")
def download_tally_template(
    dataset: str = "bills",
    current_user: User = Depends(get_current_user),
) -> Response:
    _ = current_user
    content, filename = import_service.get_tally_template_csv(dataset)
    return Response(
        content=content.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/import/tally-csv")
async def import_tally_csv(
    dataset: str = Form("bills"),
    dry_run: bool = Form(True),
    create_missing_parties: bool = Form(False),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    csv_bytes = await file.read(5 * 1024 * 1024)  # 5 MB CSV cap
    return import_service.import_tally_csv(
        db=db,
        actor=current_user,
        dataset=dataset,
        csv_bytes=csv_bytes,
        dry_run=dry_run,
        create_missing_parties=create_missing_parties,
    )


# ---------------------------------------------------------------------------
# Expiring Read-Only Party Statement Share Links
# ---------------------------------------------------------------------------


@router.post("/parties/{party_id}/share-links", status_code=status.HTTP_201_CREATED)
def create_party_share_link(
    party_id: uuid.UUID,
    expires_days: int = 7,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return share_link_service.create_share_link(
        db, current_user, party_id, expires_days=expires_days
    )


@router.get("/parties/{party_id}/share-links")
def list_party_share_links(
    party_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return share_link_service.list_share_links(db, current_user.business_id, party_id)


@router.post("/share-links/{link_id}/revoke")
def revoke_party_share_link(
    link_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return share_link_service.revoke_share_link(db, current_user, link_id)


@router.get("/public/statement/{token}")
def get_public_party_statement(
    token: str,
    db: Session = Depends(get_db),
) -> dict:
    return share_link_service.get_public_statement(db, token)


# ---------------------------------------------------------------------------
# Daily Morning Digest, Global Quick Search & Broker Portal Links
# ---------------------------------------------------------------------------


@router.get("/digest/morning")
def get_morning_digest(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return digest_service.build_morning_digest(db, current_user.business_id)


@router.get("/search")
def global_search(
    q: str = "",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return search_service.global_search(db, current_user.business_id, q)


@router.post("/brokers/{broker_id}/portal-links", status_code=status.HTTP_201_CREATED)
def create_broker_portal_link(
    broker_id: uuid.UUID,
    expires_days: int = 14,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return broker_portal_service.create_broker_portal_link(
        db, current_user, broker_id, expires_days=expires_days
    )


@router.get("/brokers/{broker_id}/portal-links")
def list_broker_portal_links(
    broker_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    return broker_portal_service.list_broker_portal_links(
        db, current_user.business_id, broker_id
    )


@router.post("/broker-portal-links/{link_id}/revoke")
def revoke_broker_portal_link(
    link_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return broker_portal_service.revoke_broker_portal_link(db, current_user, link_id)


@router.get("/public/broker-portal/{token}")
def get_public_broker_portal(
    token: str,
    db: Session = Depends(get_db),
) -> dict:
    return broker_portal_service.get_public_broker_portal(db, token)
