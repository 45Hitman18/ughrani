export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type PartyType = "buyer" | "broker" | "job_worker";
export type LanguageCode = "en" | "hi" | "gu";

export interface Party {
  id: string;
  business_id: string;
  name: string;
  contact_person: string | null;
  party_types: PartyType[];
  primary_broker_id: string | null;
  city: string | null;
  phone: string | null;
  gstin: string | null;
  credit_limit_paise: number | null;
  default_credit_days: number;
  commission_bps: number | null;
  preferred_language: LanguageCode;
  notes: string | null;
  is_voided: boolean;
}

export interface PartyDuplicateWarning {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  matched_on: string[];
}

export interface PartySummary {
  party_id: string;
  outstanding_paise: number;
  overdue_paise: number;
  paid_paise: number;
  collectible_paise: number;
  disputed_paise: number;
  discounted_paise: number;
  bills_count: number;
}

export interface PartyPayload {
  name: string;
  contact_person?: string | null;
  party_types: PartyType[];
  primary_broker_id?: string | null;
  city?: string | null;
  phone?: string | null;
  gstin?: string | null;
  credit_limit_paise?: number | null;
  default_credit_days?: number;
  commission_bps?: number | null;
  preferred_language?: LanguageCode;
  notes?: string | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createIdempotencyKey(prefix = "req"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { idempotencyKey?: string },
): Promise<T> {
  const { idempotencyKey, ...rest } = init ?? {};
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      ...(rest.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) message = body.detail;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function listParties(params?: {
  search?: string;
  party_type?: string;
}): Promise<Party[]> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set("search", params.search.trim());
  if (params?.party_type && params.party_type !== "all") {
    qs.set("party_type", params.party_type);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Party[]>(`/parties${suffix}`);
}

export function getParty(id: string): Promise<Party> {
  return apiFetch<Party>(`/parties/${id}`);
}

export function getPartySummary(id: string): Promise<PartySummary> {
  return apiFetch<PartySummary>(`/parties/${id}/summary`);
}

export function checkDuplicateParties(params: {
  name?: string;
  phone?: string;
  exclude_id?: string;
}): Promise<PartyDuplicateWarning[]> {
  const qs = new URLSearchParams();
  if (params.name?.trim()) qs.set("name", params.name.trim());
  if (params.phone?.trim()) qs.set("phone", params.phone.trim());
  if (params.exclude_id) qs.set("exclude_id", params.exclude_id);
  return apiFetch<PartyDuplicateWarning[]>(`/parties/check-duplicate?${qs.toString()}`);
}

export function createParty(payload: PartyPayload): Promise<Party> {
  return apiFetch<Party>("/parties", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateParty(
  id: string,
  payload: Partial<Omit<PartyPayload, "credit_limit_paise">>,
): Promise<Party> {
  return apiFetch<Party>(`/parties/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function updatePartyCreditLimit(
  id: string,
  credit_limit_paise: number | null,
  reason?: string,
): Promise<Party> {
  return apiFetch<Party>(`/parties/${id}/credit-limit`, {
    method: "PATCH",
    body: JSON.stringify({ credit_limit_paise, reason }),
  });
}

export interface CurrentUser {
  id: string;
  business_id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: "owner" | "munim";
  is_active: boolean;
}

export interface Bill {
  id: string;
  business_id: string;
  bill_number: string;
  bill_date: string;
  buyer_id: string;
  broker_id: string | null;
  amount_paise: number;
  credit_days: number;
  due_date: string;
  transport_name: string | null;
  lr_number: string | null;
  bale_count: number | null;
  notes?: string | null;
  status: string;
  has_open_dispute: boolean;
  is_voided: boolean;
  voided_at: string | null;
  voided_reason: string | null;
}

export interface BillWarning {
  code: "overdue_75_plus" | "credit_limit_exceeded";
  message: string;
  details: Record<string, unknown>;
}

export interface BillWarningCheckResponse {
  warnings: BillWarning[];
  outstanding_paise: number;
  credit_limit_paise: number | null;
  projected_outstanding_paise: number;
  max_overdue_days: number;
}

export interface BillCreatePayload {
  bill_number: string;
  bill_date: string;
  buyer_id: string;
  broker_id?: string | null;
  amount_paise: number;
  credit_days: number;
  transport_name?: string | null;
  lr_number?: string | null;
  bale_count?: number | null;
  notes?: string | null;
  override_warnings?: boolean;
  override_reason?: string | null;
}

export function getCurrentUser(): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/auth/me");
}

export function login(email: string, password: string): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function signup(payload: {
  business_name: string;
  city?: string;
  full_name: string;
  email: string;
  password: string;
}): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function logout(): Promise<void> {
  return apiFetch<void>("/auth/logout", { method: "POST" });
}

export interface ProfileData {
  user: CurrentUser;
  business_name: string;
  business_city: string | null;
  timezone: string;
  currency: string;
}

export function getProfile(): Promise<ProfileData> {
  return apiFetch<ProfileData>("/profile");
}

export function updateProfile(payload: {
  full_name?: string;
  phone?: string;
  business_name?: string;
  business_city?: string;
}): Promise<ProfileData> {
  return apiFetch<ProfileData>("/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function changePassword(
  current_password: string,
  new_password: string,
): Promise<{ changed: boolean }> {
  return apiFetch<{ changed: boolean }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ current_password, new_password }),
  });
}

export function listBusinessUsers(): Promise<CurrentUser[]> {
  return apiFetch<CurrentUser[]>("/users");
}

export function addMunimUser(payload: {
  full_name: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/users/munim", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function setUserActive(
  userId: string,
  is_active: boolean,
  reason?: string,
): Promise<CurrentUser> {
  return apiFetch<CurrentUser>(`/users/${userId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ is_active, reason: reason || null }),
  });
}

export function listBills(params?: {
  status?: string;
  search?: string;
  fy?: string;
}): Promise<Bill[]> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.search?.trim()) qs.set("search", params.search.trim());
  if (params?.fy && params.fy !== "all") qs.set("fy", params.fy);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Bill[]>(`/bills${suffix}`);
}

export function checkBillWarnings(
  buyer_id: string,
  amount_paise: number,
): Promise<BillWarningCheckResponse> {
  return apiFetch<BillWarningCheckResponse>("/bills/check-warnings", {
    method: "POST",
    body: JSON.stringify({ buyer_id, amount_paise }),
  });
}

export function createBill(
  payload: BillCreatePayload,
  idempotencyKey?: string,
): Promise<Bill> {
  return apiFetch<Bill>("/bills", {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey: idempotencyKey ?? createIdempotencyKey("bill"),
  });
}

export function voidBill(billId: string, reason: string): Promise<Bill> {
  return apiFetch<Bill>(`/bills/${billId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function updateBill(
  billId: string,
  payload: {
    bill_date?: string;
    credit_days?: number;
    transport_name?: string | null;
    lr_number?: string | null;
    bale_count?: number | null;
    notes?: string | null;
  },
): Promise<Bill> {
  return apiFetch<Bill>(`/bills/${billId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type PaymentMode = "rtgs_neft" | "upi" | "cash" | "angadia";

export interface AllocationPreviewItem {
  bill_id: string;
  bill_number: string;
  bill_date: string;
  due_date: string;
  bill_amount_paise: number;
  balance_before_paise: number;
  allocated_paise: number;
  katauti_paise: number;
  balance_after_paise: number;
}

export interface AllocationPreviewResponse {
  buyer_id: string;
  amount_paise: number;
  katauti_paise: number;
  total_allocated_paise: number;
  total_katauti_allocated_paise: number;
  unallocated_advance_paise: number;
  allocations: AllocationPreviewItem[];
}

export interface PaymentAllocationItem {
  id: string;
  bill_id: string;
  bill_number: string;
  amount_paise: number;
  katauti_paise: number;
  is_voided: boolean;
}

export interface Payment {
  id: string;
  business_id: string;
  buyer_id: string;
  payment_date: string;
  amount_paise: number;
  katauti_paise: number;
  allocated_paise: number;
  unallocated_advance_paise: number;
  mode: string;
  reference_number: string | null;
  notes: string | null;
  is_voided: boolean;
  voided_at: string | null;
  voided_reason: string | null;
  allocations: PaymentAllocationItem[];
}

export function listPayments(buyerId?: string): Promise<Payment[]> {
  const qs = buyerId ? `?buyer_id=${encodeURIComponent(buyerId)}` : "";
  return apiFetch<Payment[]>(`/payments${qs}`);
}

export function previewPaymentAllocation(
  buyer_id: string,
  amount_paise: number,
  katauti_paise = 0,
): Promise<AllocationPreviewResponse> {
  return apiFetch<AllocationPreviewResponse>("/payments/preview-allocation", {
    method: "POST",
    body: JSON.stringify({ buyer_id, amount_paise, katauti_paise }),
  });
}

export function createPayment(
  payload: {
    buyer_id: string;
    payment_date: string;
    amount_paise: number;
    katauti_paise?: number;
    mode: PaymentMode;
    reference_number?: string | null;
    notes?: string | null;
    allocations?: { bill_id: string; amount_paise: number; katauti_paise?: number }[] | null;
  },
  idempotencyKey?: string,
): Promise<Payment> {
  return apiFetch<Payment>("/payments", {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey: idempotencyKey ?? createIdempotencyKey("pay"),
  });
}

export function applyPaymentAdvance(
  paymentId: string,
  allocations: { bill_id: string; amount_paise: number; katauti_paise?: number }[],
): Promise<Payment> {
  return apiFetch<Payment>(`/payments/${paymentId}/allocate`, {
    method: "POST",
    body: JSON.stringify({ allocations }),
  });
}

export interface PartyHistoryItem {
  id: string;
  type: "bill" | "payment" | "dispute" | "cheque" | "follow_up";
  date: string;
  title: string;
  subtitle: string;
  amount_paise: number | null;
  status: string;
  ref_id: string;
}

export function getPartyHistory(
  partyId: string,
  itemType?: string,
): Promise<PartyHistoryItem[]> {
  const qs = itemType && itemType !== "all" ? `?item_type=${encodeURIComponent(itemType)}` : "";
  return apiFetch<PartyHistoryItem[]>(`/parties/${partyId}/history${qs}`);
}

export interface BrokerPayoutItem {
  id: string;
  payout_date: string;
  amount_paise: number;
  mode: string;
  reference_number: string | null;
  notes: string | null;
  is_voided: boolean;
  voided_reason: string | null;
}

export interface BrokerCommissionSummary {
  broker_id: string;
  broker_name: string;
  commission_bps: number;
  collected_paise: number;
  commission_earned_paise: number;
  commission_paid_paise: number;
  commission_due_paise: number;
  payouts: BrokerPayoutItem[];
}

export function getBrokerCommission(brokerId: string): Promise<BrokerCommissionSummary> {
  return apiFetch<BrokerCommissionSummary>(`/brokers/${brokerId}/commission`);
}

export function recordBrokerPayout(
  brokerId: string,
  payload: {
    payout_date: string;
    amount_paise: number;
    mode: PaymentMode;
    reference_number?: string | null;
    notes?: string | null;
  },
): Promise<BrokerCommissionSummary> {
  return apiFetch<BrokerCommissionSummary>(`/brokers/${brokerId}/payouts`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function voidBrokerPayout(
  payoutId: string,
  reason: string,
): Promise<BrokerCommissionSummary> {
  return apiFetch<BrokerCommissionSummary>(`/broker-payouts/${payoutId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function voidPayment(paymentId: string, reason: string): Promise<Payment> {
  return apiFetch<Payment>(`/payments/${paymentId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export type DisputeReasonCode =
  | "shade_variation"
  | "meter_shortage"
  | "late_delivery"
  | "damage"
  | "other";

export interface BillBuckets {
  bill_amount_paise: number;
  paid_paise: number;
  collectible_paise: number;
  disputed_paise: number;
  discounted_paise: number;
}

export interface Dispute {
  id: string;
  business_id: string;
  bill_id: string;
  raised_date: string;
  reason_code: DisputeReasonCode;
  note: string;
  disputed_amount_paise: number;
  settled_amount_paise: number;
  rejected_amount_paise: number;
  remaining_disputed_paise: number;
  status: string;
  resolution_notes: string | null;
  resolved_at: string | null;
  is_voided: boolean;
  voided_reason: string | null;
}

export function getBillBuckets(billId: string): Promise<BillBuckets> {
  return apiFetch<BillBuckets>(`/bills/${billId}/buckets`);
}

export function listBillDisputes(billId: string): Promise<Dispute[]> {
  return apiFetch<Dispute[]>(`/bills/${billId}/disputes`);
}

export function raiseDispute(
  billId: string,
  payload: {
    amount_paise: number;
    reason_code: DisputeReasonCode;
    note?: string | null;
    raised_date: string;
  },
): Promise<Dispute> {
  return apiFetch<Dispute>(`/bills/${billId}/disputes`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resolveDispute(
  disputeId: string,
  payload: {
    resolution: "settled" | "rejected";
    amount_paise: number;
    notes?: string | null;
  },
): Promise<Dispute> {
  return apiFetch<Dispute>(`/disputes/${disputeId}/resolve`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface Cheque {
  id: string;
  business_id: string;
  buyer_id: string;
  payment_id: string | null;
  cheque_number: string;
  bank_name: string;
  cheque_date: string;
  amount_paise: number;
  linked_bill_ids: string[];
  status: "received" | "deposited" | "cleared" | "bounced" | "cancelled";
  bounced_reason: string | null;
  follow_up_logged_at: string | null;
  due_soon: boolean;
  needs_follow_up: boolean;
  notes: string | null;
  is_voided: boolean;
}

export function listCheques(params?: {
  start_date?: string;
  end_date?: string;
}): Promise<Cheque[]> {
  const qs = new URLSearchParams();
  if (params?.start_date) qs.set("start_date", params.start_date);
  if (params?.end_date) qs.set("end_date", params.end_date);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Cheque[]>(`/cheques${suffix}`);
}

export function createCheque(
  payload: {
    buyer_id: string;
    cheque_number: string;
    bank_name: string;
    amount_paise: number;
    cheque_date: string;
    linked_bill_ids?: string[];
    notes?: string | null;
  },
  idempotencyKey?: string,
): Promise<Cheque> {
  return apiFetch<Cheque>("/cheques", {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey: idempotencyKey ?? createIdempotencyKey("chq"),
  });
}

export function voidCheque(chequeId: string, reason: string): Promise<Cheque> {
  return apiFetch<Cheque>(`/cheques/${chequeId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function transitionCheque(
  chequeId: string,
  status: "deposited" | "cleared" | "bounced" | "cancelled",
  reason?: string,
): Promise<Cheque> {
  return apiFetch<Cheque>(`/cheques/${chequeId}/transition`, {
    method: "POST",
    body: JSON.stringify({ status, reason }),
  });
}

export function logChequeFollowUp(
  chequeId: string,
  payload: {
    channel: "call" | "whatsapp" | "visit" | "broker";
    outcome: string;
    next_follow_up_date?: string | null;
  },
): Promise<Cheque> {
  return apiFetch<Cheque>(`/cheques/${chequeId}/follow-up`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface CallListItem {
  buyer_id: string;
  buyer_name: string;
  buyer_phone: string | null;
  buyer_city: string | null;
  broker_id: string | null;
  broker_name: string | null;
  broker_phone: string | null;
  collectible_paise: number;
  oldest_unpaid_days: number;
  rank_tier: "broken_promise" | "90_plus" | "60_plus" | "follow_up_today" | "collectible";
  reason: string;
  is_broken_promise: boolean;
  follow_up_today: boolean;
  last_promise_amount_paise: number | null;
  last_promise_date: string | null;
}

export function getCallList(): Promise<CallListItem[]> {
  return apiFetch<CallListItem[]>("/call-list");
}

export function logFollowUpCall(payload: {
  buyer_id: string;
  spoke_to: "buyer" | "broker";
  outcome: "promised" | "dispute" | "no_answer";
  promised_amount_paise?: number | null;
  promised_date?: string | null;
  next_follow_up_date?: string | null;
}): Promise<{ id: string }> {
  return apiFetch<{ id: string }>("/follow-ups", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface WhatsAppReminder {
  party_id: string;
  party_name: string;
  language: LanguageCode;
  buyer_phone: string | null;
  broker_name: string | null;
  broker_phone: string | null;
  total_collectible_paise: number;
  total_disputed_paise: number;
  message: string;
  buyer_wa_url: string;
  broker_wa_url: string;
}

export function getWhatsAppReminder(
  partyId: string,
  language?: LanguageCode,
): Promise<WhatsAppReminder> {
  const qs = language ? `?language=${language}` : "";
  return apiFetch<WhatsAppReminder>(`/parties/${partyId}/whatsapp-reminder${qs}`);
}

export function logWhatsAppReminderOpened(
  partyId: string,
  recipient: "buyer" | "broker",
  language: LanguageCode,
): Promise<{ logged: boolean; follow_up_id: string }> {
  return apiFetch<{ logged: boolean; follow_up_id: string }>(
    `/parties/${partyId}/whatsapp-log`,
    {
      method: "POST",
      body: JSON.stringify({ recipient, language }),
    },
  );
}

export function getKhataPdfUrl(partyId: string): string {
  return `${API_URL}/parties/${partyId}/khata.pdf`;
}

export interface DashboardResponse {
  as_of_date: string;
  totals: {
    outstanding_paise: number;
    collectible_paise: number;
    disputed_paise: number;
    unallocated_advance_paise: number;
    collected_this_month_paise: number;
    cheques_due_week_paise: number;
    cheques_due_week_count: number;
  };
  ageing: {
    not_due: number;
    days_1_30: number;
    days_31_60: number;
    days_61_90: number;
    days_90_plus: number;
  };
  top_buyers: {
    buyer_id: string;
    buyer_name: string;
    city: string | null;
    stuck_paise: number;
    overdue_paise: number;
  }[];
  brokers: {
    broker_id: string;
    broker_name: string;
    commission_bps: number;
    outstanding_paise: number;
    collected_paise: number;
    commission_due_paise: number;
  }[];
  fy?: string;
  available_fys?: string[];
}

export function getDashboard(fy?: string): Promise<DashboardResponse> {
  const qs = fy && fy !== "all" ? `?fy=${encodeURIComponent(fy)}` : "";
  return apiFetch<DashboardResponse>(`/dashboard${qs}`);
}

export type JobWorkProcess =
  | "bleaching"
  | "dyeing"
  | "printing"
  | "embroidery"
  | "stitching";

export interface Challan {
  id: string;
  challan_number: string;
  challan_date: string;
  job_worker_id: string;
  mill_name: string;
  process: JobWorkProcess;
  unit: "meters" | "kg";
  lot_number: string | null;
  sent_qty: string;
  fresh_received_qty: string;
  damaged_received_qty: string;
  total_received_qty: string;
  pending_qty: string;
  rate_per_unit_paise: number;
  allowed_shrinkage_pct: string;
  expected_return_date: string | null;
  actual_shrinkage_pct: string | null;
  shortage_qty: string | null;
  status: string;
  display_status: string;
  is_late: boolean;
  shrinkage_above_limit: boolean;
  notes: string | null;
}

export interface JobWorkDashboard {
  cloth_at_mills: {
    mill_id: string;
    mill_name: string;
    open_challans: number;
    pending_qty: string;
  }[];
  late_challans: Challan[];
  high_shrinkage_challans: Challan[];
}

export interface MillStatement {
  business_name: string;
  mill_id: string;
  mill_name: string;
  year: number;
  month: number;
  fresh_qty: string;
  damaged_qty: string;
  shortage_qty: string;
  gross_paise: number;
  shortage_recovery_rate_paise: number;
  damage_recovery_rate_paise: number;
  shortage_recovery_paise: number;
  damage_recovery_paise: number;
  net_payable_paise: number;
}

export function listChallans(params?: {
  mill_id?: string;
  status?: string;
}): Promise<Challan[]> {
  const qs = new URLSearchParams();
  if (params?.mill_id) qs.set("mill_id", params.mill_id);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<Challan[]>(`/challans${suffix}`);
}

export function createChallan(
  payload: {
    challan_number: string;
    challan_date: string;
    job_worker_id: string;
    process: JobWorkProcess;
    unit: "meters" | "kg";
    sent_qty: string;
    lot_number?: string | null;
    rate_per_unit_paise: number;
    allowed_shrinkage_pct?: string | null;
    expected_return_date?: string | null;
  },
  idempotencyKey?: string,
): Promise<Challan> {
  return apiFetch<Challan>("/challans", {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey: idempotencyKey ?? createIdempotencyKey("chal"),
  });
}

export function voidChallan(challanId: string, reason: string): Promise<Challan> {
  return apiFetch<Challan>(`/challans/${challanId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export interface ChallanReceiptLineItem {
  id: string;
  challan_id: string | null;
  challan_number: string;
  unit: string;
  lot_number: string | null;
  colour: string | null;
  fresh_qty: string;
  damaged_qty: string;
  notes: string | null;
  is_voided: boolean;
}

export interface ChallanReceiptItem {
  id: string;
  receipt_number: string;
  receipt_date: string;
  job_worker_id: string | null;
  mill_name: string;
  fresh_total: string;
  damaged_total: string;
  notes: string | null;
  is_voided: boolean;
  voided_reason: string | null;
  lines: ChallanReceiptLineItem[];
}

export function listChallanReceipts(millId?: string): Promise<ChallanReceiptItem[]> {
  const qs = millId ? `?mill_id=${encodeURIComponent(millId)}` : "";
  return apiFetch<ChallanReceiptItem[]>(`/challan-receipts${qs}`);
}

export function voidChallanReceipt(
  receiptId: string,
  reason: string,
): Promise<{ id: string; is_voided: boolean; voided_reason: string }> {
  return apiFetch<{ id: string; is_voided: boolean; voided_reason: string }>(
    `/challan-receipts/${receiptId}/void`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export function recordChallanReceipt(
  payload: {
    receipt_number: string;
    receipt_date: string;
    lines: {
      challan_id: string;
      lot_number?: string | null;
      colour?: string | null;
      fresh_qty: string;
      damaged_qty: string;
      notes?: string | null;
    }[];
    owner_confirm_over_receipt?: boolean;
  },
  idempotencyKey?: string,
): Promise<{ id: string; receipt_number: string }> {
  return apiFetch<{ id: string; receipt_number: string }>("/challan-receipts", {
    method: "POST",
    body: JSON.stringify(payload),
    idempotencyKey: idempotencyKey ?? createIdempotencyKey("rec"),
  });
}

export interface AuditLogItem {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  reason: string | null;
  metadata_json: Record<string, unknown> | null;
  actor_name: string;
  actor_email: string | null;
  actor_role: string | null;
  created_at: string;
}

export function getAuditLogs(entityType?: string): Promise<AuditLogItem[]> {
  const qs =
    entityType && entityType !== "all"
      ? `?entity_type=${encodeURIComponent(entityType)}`
      : "";
  return apiFetch<AuditLogItem[]>(`/audit-logs${qs}`);
}

export function getExportCsvUrl(
  dataset: "bills" | "payments" | "parties" | "challans",
): string {
  return `${API_URL}/export/csv?dataset=${dataset}`;
}

export function getExportJsonUrl(): string {
  return `${API_URL}/export`;
}

export function forgotPassword(
  email: string,
): Promise<{ message: string; dev_reset_token?: string }> {
  return apiFetch<{ message: string; dev_reset_token?: string }>(
    "/auth/forgot-password",
    {
      method: "POST",
      body: JSON.stringify({ email }),
    },
  );
}

export function resetPassword(
  token: string,
  new_password: string,
): Promise<{ reset: boolean }> {
  return apiFetch<{ reset: boolean }>("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, new_password }),
  });
}

export function closeChallan(challanId: string): Promise<Challan> {
  return apiFetch<Challan>(`/challans/${challanId}/close`, { method: "POST" });
}

export function getJobWorkDashboard(): Promise<JobWorkDashboard> {
  return apiFetch<JobWorkDashboard>("/job-work/dashboard");
}

export function getMillStatement(params: {
  mill_id: string;
  year: number;
  month: number;
  shortage_recovery_rate_paise: number;
  damage_recovery_rate_paise: number;
}): Promise<MillStatement> {
  const qs = new URLSearchParams({
    mill_id: params.mill_id,
    year: String(params.year),
    month: String(params.month),
    shortage_recovery_rate_paise: String(params.shortage_recovery_rate_paise),
    damage_recovery_rate_paise: String(params.damage_recovery_rate_paise),
  });
  return apiFetch<MillStatement>(`/job-work/mill-statement?${qs.toString()}`);
}

export function getMillStatementPdfUrl(params: {
  mill_id: string;
  year: number;
  month: number;
  shortage_recovery_rate_paise: number;
  damage_recovery_rate_paise: number;
}): string {
  const qs = new URLSearchParams({
    mill_id: params.mill_id,
    year: String(params.year),
    month: String(params.month),
    shortage_recovery_rate_paise: String(params.shortage_recovery_rate_paise),
    damage_recovery_rate_paise: String(params.damage_recovery_rate_paise),
  });
  return `${API_URL}/job-work/mill-statement.pdf?${qs.toString()}`;
}

// ---------------------------------------------------------------------------
// Photo / PDF Attachments
// ---------------------------------------------------------------------------

export type AttachmentEntityType =
  | "bill"
  | "challan"
  | "challan_receipt"
  | "dispute";

export type AttachmentCategory =
  | "lr_bilty"
  | "challan"
  | "damaged_cloth"
  | "other";

export interface AttachmentItem {
  id: string;
  entity_type: AttachmentEntityType;
  entity_id: string;
  category: AttachmentCategory;
  file_name: string;
  content_type: string;
  size_bytes: number;
  caption: string | null;
  is_voided: boolean;
  created_at: string | null;
  file_url: string;
}

export function getAttachmentFileUrl(attachmentId: string): string {
  return `${API_URL}/attachments/${attachmentId}/file`;
}

export function listAttachments(
  entityType: AttachmentEntityType,
  entityId: string,
): Promise<AttachmentItem[]> {
  const qs = new URLSearchParams({
    entity_type: entityType,
    entity_id: entityId,
  });
  return apiFetch<AttachmentItem[]>(`/attachments?${qs.toString()}`);
}

export async function uploadAttachment(params: {
  entityType: AttachmentEntityType;
  entityId: string;
  category: AttachmentCategory;
  caption?: string;
  file: File;
}): Promise<AttachmentItem> {
  const form = new FormData();
  form.append("entity_type", params.entityType);
  form.append("entity_id", params.entityId);
  form.append("category", params.category);
  if (params.caption) form.append("caption", params.caption);
  form.append("file", params.file);

  const res = await fetch(`${API_URL}/attachments`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(res.status, err.detail || "Upload failed");
  }
  return res.json();
}

export function voidAttachment(
  attachmentId: string,
  reason: string,
): Promise<AttachmentItem> {
  return apiFetch<AttachmentItem>(`/attachments/${attachmentId}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

// ---------------------------------------------------------------------------
// Tally Daybook / CSV Import
// ---------------------------------------------------------------------------

export interface TallyImportRow {
  row: number;
  reference: string;
  party: string;
  amount_paise: number;
  status: "ready" | "imported" | "skipped" | "error";
  reason: string | null;
}

export interface TallyImportResult {
  dataset: "bills" | "payments";
  dry_run: boolean;
  total_rows: number;
  imported_count: number;
  skipped_count: number;
  error_count: number;
  created_parties: string[];
  rows: TallyImportRow[];
}

export function getTallyTemplateUrl(dataset: "bills" | "payments"): string {
  return `${API_URL}/import/tally-template?dataset=${dataset}`;
}

export async function importTallyCsv(params: {
  dataset: "bills" | "payments";
  dryRun: boolean;
  createMissingParties: boolean;
  file: File;
}): Promise<TallyImportResult> {
  const form = new FormData();
  form.append("dataset", params.dataset);
  form.append("dry_run", params.dryRun ? "true" : "false");
  form.append(
    "create_missing_parties",
    params.createMissingParties ? "true" : "false",
  );
  form.append("file", params.file);

  const res = await fetch(`${API_URL}/import/tally-csv`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(res.status, err.detail || "CSV import failed");
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Expiring Read-Only Party Statement Share Links
// ---------------------------------------------------------------------------

export interface ShareLinkCreated {
  id: string;
  party_id: string;
  token: string;
  share_path: string;
  expires_at: string;
  view_count: number;
}

export interface ShareLinkItem {
  id: string;
  party_id: string;
  status: "active" | "expired" | "revoked";
  expires_at: string;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string | null;
}

export interface PublicStatement {
  business: { name: string; city: string | null };
  party: { name: string; contact_person: string | null; city: string | null };
  broker_name: string | null;
  expires_at: string;
  summary: {
    total_billed_paise: number;
    paid_paise: number;
    discounted_paise: number;
    disputed_paise: number;
    collectible_paise: number;
    closing_balance_paise: number;
  };
  entries: {
    date: string;
    label: string;
    debit_paise: number;
    credit_paise: number;
    balance_paise: number;
  }[];
}

export function createPartyShareLink(
  partyId: string,
  expiresDays = 7,
): Promise<ShareLinkCreated> {
  return apiFetch<ShareLinkCreated>(
    `/parties/${partyId}/share-links?expires_days=${expiresDays}`,
    { method: "POST" },
  );
}

export function listPartyShareLinks(partyId: string): Promise<ShareLinkItem[]> {
  return apiFetch<ShareLinkItem[]>(`/parties/${partyId}/share-links`);
}

export function revokePartyShareLink(
  linkId: string,
): Promise<{ id: string; status: string }> {
  return apiFetch<{ id: string; status: string }>(
    `/share-links/${linkId}/revoke`,
    { method: "POST" },
  );
}

export async function getPublicStatement(
  token: string,
): Promise<PublicStatement> {
  const res = await fetch(
    `${API_URL}/public/statement/${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(res.status, err.detail || "Statement unavailable");
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Daily Morning Digest, Global Quick Search & Broker Portal Links
// ---------------------------------------------------------------------------

export interface MorningDigest {
  date: string;
  business_name: string;
  top_calls: {
    buyer_id: string;
    buyer_name: string;
    reason: string;
    collectible_paise: number;
    broker_name: string | null;
  }[];
  cheques_due_soon: {
    id: string;
    cheque_number: string;
    buyer_name: string;
    amount_paise: number;
    cheque_date: string;
  }[];
  bounced_cheques: {
    id: string;
    cheque_number: string;
    buyer_name: string;
    amount_paise: number;
    cheque_date: string;
  }[];
  late_challans: {
    id: string;
    challan_number: string;
    mill_name: string;
    pending_qty: string;
    unit: string;
    expected_return_date: string | null;
  }[];
  text: string;
}

export function getMorningDigest(): Promise<MorningDigest> {
  return apiFetch<MorningDigest>("/digest/morning");
}

export interface GlobalSearchResults {
  query: string;
  parties: {
    id: string;
    name: string;
    city: string | null;
    phone: string | null;
    party_types: string[];
  }[];
  bills: {
    id: string;
    bill_number: string;
    lr_number: string | null;
    buyer_id: string;
    buyer_name: string;
    amount_paise: number;
    status: string;
  }[];
  cheques: {
    id: string;
    cheque_number: string;
    bank_name: string;
    buyer_id: string;
    buyer_name: string;
    amount_paise: number;
    status: string;
  }[];
}

export function globalSearch(q: string): Promise<GlobalSearchResults> {
  return apiFetch<GlobalSearchResults>(`/search?q=${encodeURIComponent(q)}`);
}

export interface BrokerPortalLinkCreated {
  id: string;
  broker_id: string;
  token: string;
  portal_path: string;
  expires_at: string;
  view_count: number;
}

export interface BrokerPortalLinkItem {
  id: string;
  broker_id: string;
  status: "active" | "expired" | "revoked";
  expires_at: string;
  view_count: number;
  last_viewed_at: string | null;
  created_at: string | null;
}

export interface PublicBrokerPortal {
  business: { name: string; city: string | null };
  broker: { name: string; city: string | null };
  expires_at: string;
  commission: {
    commission_bps: number;
    collected_paise: number;
    commission_earned_paise: number;
    commission_paid_paise: number;
    commission_due_paise: number;
  };
  total_collectible_paise: number;
  overdue_bills: {
    bill_number: string;
    bill_date: string;
    due_date: string;
    buyer_name: string;
    buyer_city: string | null;
    buyer_phone: string | null;
    collectible_paise: number;
    overdue_days: number;
    is_overdue: boolean;
  }[];
  open_bills: {
    bill_number: string;
    bill_date: string;
    due_date: string;
    buyer_name: string;
    buyer_city: string | null;
    buyer_phone: string | null;
    collectible_paise: number;
    overdue_days: number;
    is_overdue: boolean;
  }[];
}

export function createBrokerPortalLink(
  brokerId: string,
  expiresDays = 14,
): Promise<BrokerPortalLinkCreated> {
  return apiFetch<BrokerPortalLinkCreated>(
    `/brokers/${brokerId}/portal-links?expires_days=${expiresDays}`,
    { method: "POST" },
  );
}

export function listBrokerPortalLinks(
  brokerId: string,
): Promise<BrokerPortalLinkItem[]> {
  return apiFetch<BrokerPortalLinkItem[]>(`/brokers/${brokerId}/portal-links`);
}

export function revokeBrokerPortalLink(
  linkId: string,
): Promise<{ id: string; status: string }> {
  return apiFetch<{ id: string; status: string }>(
    `/broker-portal-links/${linkId}/revoke`,
    { method: "POST" },
  );
}

export async function getPublicBrokerPortal(
  token: string,
): Promise<PublicBrokerPortal> {
  const res = await fetch(
    `${API_URL}/public/broker-portal/${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(res.status, err.detail || "Broker portal unavailable");
  }
  return res.json();
}
