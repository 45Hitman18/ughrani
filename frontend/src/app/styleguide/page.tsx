"use client";

import { useState } from "react";
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Select,
  Stat,
  Tabs,
  Tag,
  Toast,
  TopBar,
  type Column,
} from "@/components/ui";

type LedgerRow = {
  id: string;
  party: string;
  city: string;
  dalal: string;
  billNo: string;
  billDate: string;
  dueDate: string;
  amount: string;
  status: "Open" | "Part Paid" | "Overdue" | "Bounced PDC";
};

const LEDGER_ROWS: LedgerRow[] = [
  {
    id: "1",
    party: "Shree Radhe Sarees",
    city: "Surat",
    dalal: "Maheshbhai Shah",
    billNo: "SR-2026-412",
    billDate: "12 Aug 2026",
    dueDate: "10 Nov 2026",
    amount: "₹4,20,000",
    status: "Overdue",
  },
  {
    id: "2",
    party: "Meenakshi Prints",
    city: "Jetpur",
    dalal: "Kishorbhai Patel",
    billNo: "SR-2026-438",
    billDate: "04 Sep 2026",
    dueDate: "03 Dec 2026",
    amount: "₹1,85,500",
    status: "Bounced PDC",
  },
  {
    id: "3",
    party: "Vardhman Fabrics",
    city: "Ahmedabad",
    dalal: "Direct",
    billNo: "SR-2026-461",
    billDate: "18 Oct 2026",
    dueDate: "16 Jan 2027",
    amount: "₹2,74,000",
    status: "Part Paid",
  },
  {
    id: "4",
    party: "Mahaveer Suitings",
    city: "Bhilwara",
    dalal: "Ramesh Jain",
    billNo: "SR-2026-489",
    billDate: "02 Nov 2026",
    dueDate: "31 Jan 2027",
    amount: "₹3,12,800",
    status: "Open",
  },
];

type ChallanRow = {
  id: string;
  challanNo: string;
  mill: string;
  sentDate: string;
  sentMeters: string;
  returnedMeters: string;
  shrinkage: string;
  status: "In Mill" | "Part Returned";
};

const CHALLAN_ROWS: ChallanRow[] = [
  {
    id: "c1",
    challanNo: "DC-118",
    mill: "Ganesh Dyeing Mills",
    sentDate: "28 Nov 2026",
    sentMeters: "2,400.00 m",
    returnedMeters: "1,120.50 m",
    shrinkage: "3.2%",
    status: "Part Returned",
  },
  {
    id: "c2",
    challanNo: "DC-124",
    mill: "Saraswati Process House",
    sentDate: "09 Dec 2026",
    sentMeters: "1,850.00 m",
    returnedMeters: "0.00 m",
    shrinkage: "—",
    status: "In Mill",
  },
];

function statusTone(status: LedgerRow["status"]) {
  if (status === "Overdue" || status === "Bounced PDC") return "alert";
  if (status === "Part Paid") return "cobalt";
  return "default";
}

const SWATCHES = [
  { name: "--paper", hex: "#EDEBE6", role: "Page ground", text: "text-ink" },
  { name: "--sheet", hex: "#F4F2ED", role: "Panels, drawers", text: "text-ink" },
  { name: "--ink", hex: "#141414", role: "Primary text", text: "text-paper" },
  { name: "--muted", hex: "#6D6A63", role: "Labels & notes", text: "text-paper" },
  { name: "--cobalt", hex: "#1F3FB0", role: "Primary accent", text: "text-white" },
  { name: "--alert", hex: "#A3321F", role: "Overdue / bounced only", text: "text-white" },
];

export default function StyleguidePage() {
  const [tab, setTab] = useState("bills");
  const [drawerRow, setDrawerRow] = useState<LedgerRow | null>(null);
  const [toast, setToast] = useState<{ open: boolean; message: string; tone: "cobalt" | "alert" }>({
    open: false,
    message: "",
    tone: "cobalt",
  });
  const [dalal, setDalal] = useState("mahesh");

  const ledgerColumns: Column<LedgerRow>[] = [
    {
      key: "party",
      header: "Party",
      render: (r) => (
        <div>
          <p className="font-serif text-[18px] leading-tight text-ink">
            {r.party}
          </p>
          <p className="text-[12px] text-muted">
            {r.city} · {r.dalal}
          </p>
        </div>
      ),
    },
    {
      key: "billNo",
      header: "Bill No",
      render: (r) => <span>{r.billNo}</span>,
    },
    {
      key: "dueDate",
      header: "Due Date",
      render: (r) => <span>{r.dueDate}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <Tag tone={statusTone(r.status)}>{r.status}</Tag>,
    },
    {
      key: "amount",
      header: "Outstanding",
      align: "right",
      render: (r) => (
        <span
          className={`font-serif text-[20px] leading-none ${
            r.status === "Overdue" || r.status === "Bounced PDC"
              ? "text-alert"
              : "text-ink"
          }`}
        >
          {r.amount}
        </span>
      ),
    },
  ];

  const challanColumns: Column<ChallanRow>[] = [
    {
      key: "challanNo",
      header: "Challan",
      render: (r) => <span>{r.challanNo}</span>,
    },
    {
      key: "mill",
      header: "Job-Work Mill",
      render: (r) => (
        <span className="font-serif text-[18px] leading-tight">{r.mill}</span>
      ),
    },
    {
      key: "sentDate",
      header: "Sent",
      render: (r) => <span>{r.sentDate}</span>,
    },
    {
      key: "sentMeters",
      header: "Grey Sent",
      align: "right",
      render: (r) => <span>{r.sentMeters}</span>,
    },
    {
      key: "returnedMeters",
      header: "Returned",
      align: "right",
      render: (r) => <span>{r.returnedMeters}</span>,
    },
    {
      key: "shrinkage",
      header: "Shrinkage",
      align: "right",
      render: (r) => <span>{r.shrinkage}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Tag tone={r.status === "Part Returned" ? "cobalt" : "default"}>
          {r.status}
        </Tag>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/"
        backLabel="← Health"
        wordmark="Ughrani"
        rightLabel="Catalogue · Styleguide"
      />

      <main className="mx-auto max-w-6xl space-y-14 px-4 py-10 md:px-8 md:py-14">
        {/* Title & Intro */}
        <section className="border-b border-rule pb-8">
          <p className="micro-label mb-3 text-muted">
            Edition 01 · Editorial Print System
          </p>
          <h1 className="title-mask">
            <span className="page-title title-reveal">
              Design Catalogue <span className="italic">&amp;</span> Components
            </span>
          </h1>
          <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-muted">
            Warm paper ground, black ink, one cobalt accent, thin 1px rules, and
            square edges. Built for traders and munims in Surat, Ahmedabad,
            Jetpur, and Bhilwara. Fallback scripts:{" "}
            <span className="text-ink">શ્રી રાધે સાડીઝ</span> ·{" "}
            <span className="text-ink">उघराणी बही</span>.
          </p>
        </section>

        {/* Colours */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">01 · Colour Palette</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {SWATCHES.map((swatch) => (
              <div key={swatch.name} className="border border-rule bg-sheet">
                <div
                  className={`flex h-20 items-end border-b border-rule p-2.5 ${swatch.text}`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  <span className="micro-label">{swatch.hex}</span>
                </div>
                <div className="p-2.5">
                  <p className="text-[12px] font-medium text-ink">
                    {swatch.name}
                  </p>
                  <p className="text-[11px] text-muted">{swatch.role}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Stats */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">02 · Stat Blocks</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Total Outstanding"
              value="₹11,92,300"
              note="4 active parties"
            />
            <Stat
              label="Overdue (90+ Days)"
              value="₹4,20,000"
              note="1 bill past due"
              tone="alert"
            />
            <Stat
              label="Bounced PDC"
              value="₹1,85,500"
              note="Follow up with dalal"
              tone="alert"
            />
            <Stat
              label="Grey at Mills"
              value="3,129.50 m"
              note="2 open challans"
              tone="cobalt"
            />
          </div>
        </section>

        {/* Buttons & Tags */}
        <section className="grid items-stretch gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h2 className="micro-label text-muted">03 · Buttons (44px)</h2>
            <div className="flex flex-1 flex-wrap content-center items-center gap-2.5 border border-rule bg-sheet p-5">
              <Button
                variant="primary"
                onClick={() =>
                  setToast({
                    open: true,
                    message: "Payment of ₹75,000 logged for Shree Radhe Sarees.",
                    tone: "cobalt",
                  })
                }
              >
                Log Payment
              </Button>
              <Button
                variant="outline"
                onClick={() => setDrawerRow(LEDGER_ROWS[0])}
              >
                Open Drawer
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  setToast({
                    open: true,
                    message: "Cheque #402189 marked bounced.",
                    tone: "alert",
                  })
                }
              >
                Alert Toast
              </Button>
              <Button disabled>Disabled</Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="micro-label text-muted">04 · Tags (21px Boxed)</h2>
            <div className="flex flex-1 flex-wrap content-center items-center gap-2.5 border border-rule bg-sheet p-5">
              <Tag>Open</Tag>
              <Tag tone="cobalt">Part Paid</Tag>
              <Tag tone="cobalt">PDC Held</Tag>
              <Tag tone="alert">Overdue</Tag>
              <Tag tone="alert">Bounced PDC</Tag>
              <Tag tone="muted">Voided</Tag>
            </div>
          </div>
        </section>

        {/* Form Controls */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">05 · Field &amp; Select (16px Inputs)</h2>
          <div className="grid gap-5 border border-rule bg-sheet p-5 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="Party Name"
              placeholder="e.g. Shree Radhe Sarees"
              defaultValue="Shree Radhe Sarees"
            />
            <Field
              label="Amount (₹)"
              type="text"
              inputMode="numeric"
              defaultValue="4,20,000"
              hint="Stored as integer paise"
            />
            <Select
              label="Broker (Dalal)"
              value={dalal}
              onChange={(e) => setDalal(e.target.value)}
              options={[
                { value: "mahesh", label: "Maheshbhai Shah (1.5%)" },
                { value: "kishor", label: "Kishorbhai Patel (1%)" },
                { value: "ramesh", label: "Ramesh Jain (2%)" },
                { value: "direct", label: "Direct (No dalal)" },
              ]}
            />
            <Field
              label="Cheque Date"
              defaultValue="18 Dec 2026"
              error="Cheque returned — insufficient funds"
            />
          </div>
        </section>

        {/* Tabs & DataTable */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <h2 className="micro-label text-muted">
              06 · Tabs &amp; DataTable (Stacks on Mobile)
            </h2>
            <Tabs
              ariaLabel="Ledger sections"
              value={tab}
              onChange={setTab}
              items={[
                { id: "bills", label: "Bills", count: LEDGER_ROWS.length },
                { id: "challans", label: "Job-Work", count: CHALLAN_ROWS.length },
                { id: "empty", label: "Voided", count: 0 },
              ]}
            />
          </div>

          {tab === "bills" ? (
            <DataTable
              columns={ledgerColumns}
              rows={LEDGER_ROWS}
              rowKey={(r) => r.id}
              onRowClick={(r) => setDrawerRow(r)}
            />
          ) : tab === "challans" ? (
            <DataTable
              columns={challanColumns}
              rows={CHALLAN_ROWS}
              rowKey={(r) => r.id}
            />
          ) : (
            <EmptyState
              title="No voided records"
              description="Financial entries are never hard-deleted. Any bill or payment voided with a reason will appear here."
              action={
                <Button variant="outline" onClick={() => setTab("bills")}>
                  Back to Bills
                </Button>
              }
            />
          )}
        </section>

        {/* Standalone EmptyState preview */}
        <section className="space-y-4">
          <h2 className="micro-label text-muted">07 · EmptyState</h2>
          <EmptyState
            title="No post-dated cheques due this week"
            description="Record incoming PDCs against any party to keep maturity reminders and dalal follow-ups in one place."
            action={
              <Button
                variant="primary"
                onClick={() =>
                  setToast({
                    open: true,
                    message: "This is a styleguide preview action.",
                    tone: "cobalt",
                  })
                }
              >
                Add First PDC
              </Button>
            }
          />
        </section>
      </main>

      {/* Detail Drawer */}
      <Drawer
        open={drawerRow !== null}
        onClose={() => setDrawerRow(null)}
        subtitle={drawerRow ? `Bill ${drawerRow.billNo}` : undefined}
        title={drawerRow?.party ?? ""}
        footer={
          <div className="flex gap-3">
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                const name = drawerRow?.party ?? "party";
                setDrawerRow(null);
                setToast({
                  open: true,
                  message: `Opened quick payment for ${name}.`,
                  tone: "cobalt",
                });
              }}
            >
              Log Payment
            </Button>
            <Button variant="outline" onClick={() => setDrawerRow(null)}>
              Close
            </Button>
          </div>
        }
      >
        {drawerRow ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-rule pb-4">
              <div>
                <p className="micro-label text-muted">Outstanding</p>
                <p
                  className={`mt-1 font-serif text-[36px] leading-none tabular-nums ${
                    drawerRow.status === "Overdue" ||
                    drawerRow.status === "Bounced PDC"
                      ? "text-alert"
                      : "text-ink"
                  }`}
                >
                  {drawerRow.amount}
                </p>
              </div>
              <Tag tone={statusTone(drawerRow.status)}>{drawerRow.status}</Tag>
            </div>

            <dl className="divide-y divide-rule border border-rule bg-paper">
              <div className="flex justify-between px-4 py-3 text-[14px]">
                <dt className="micro-label text-muted">City</dt>
                <dd>{drawerRow.city}</dd>
              </div>
              <div className="flex justify-between px-4 py-3 text-[14px]">
                <dt className="micro-label text-muted">Dalal</dt>
                <dd>{drawerRow.dalal}</dd>
              </div>
              <div className="flex justify-between px-4 py-3 text-[14px]">
                <dt className="micro-label text-muted">Bill Date</dt>
                <dd className="tabular-nums">{drawerRow.billDate}</dd>
              </div>
              <div className="flex justify-between px-4 py-3 text-[14px]">
                <dt className="micro-label text-muted">Due Date</dt>
                <dd className="tabular-nums">{drawerRow.dueDate}</dd>
              </div>
            </dl>

            <p className="text-[13px] leading-relaxed text-muted">
              Click outside, press <span className="text-ink">Esc</span>, or use
              Close to dismiss this drawer. Reveal uses a clip-path transition
              and respects <span className="text-ink">prefers-reduced-motion</span>.
            </p>
          </div>
        ) : null}
      </Drawer>

      {/* Toast */}
      <Toast
        open={toast.open}
        message={toast.message}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </div>
  );
}
