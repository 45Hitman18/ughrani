"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Field, Select, Tag } from "@/components/ui";
import {
  checkDuplicateParties,
  type LanguageCode,
  type Party,
  type PartyDuplicateWarning,
  type PartyPayload,
  type PartyType,
} from "@/lib/api";
import {
  formatCommissionInputFromBps,
  formatRupeesInputFromPaise,
  parsePercentToBps,
  parseRupeesToPaise,
  PARTY_TYPE_LABELS,
} from "@/lib/format";

export interface PartyFormProps {
  mode: "create" | "edit";
  initial?: Party;
  brokers: Party[];
  submitting: boolean;
  onSubmit: (payload: PartyPayload) => Promise<void>;
  onCancel: () => void;
}

const ALL_TYPES: PartyType[] = ["buyer", "broker", "job_worker"];

export function PartyForm({
  mode,
  initial,
  brokers,
  submitting,
  onSubmit,
  onCancel,
}: PartyFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [contactPerson, setContactPerson] = useState(initial?.contact_person ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [gstin, setGstin] = useState(initial?.gstin ?? "");
  const [partyTypes, setPartyTypes] = useState<PartyType[]>(
    initial?.party_types?.length ? initial.party_types : ["buyer"],
  );
  const [primaryBrokerId, setPrimaryBrokerId] = useState(initial?.primary_broker_id ?? "");
  const [commissionPct, setCommissionPct] = useState(
    formatCommissionInputFromBps(initial?.commission_bps),
  );
  const [creditLimit, setCreditLimit] = useState(
    formatRupeesInputFromPaise(initial?.credit_limit_paise),
  );
  const [creditDays, setCreditDays] = useState(String(initial?.default_credit_days ?? 60));
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(
    initial?.preferred_language ?? "en",
  );
  const [error, setError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<PartyDuplicateWarning[]>([]);

  useEffect(() => {
    const trimmedName = name.trim();
    const digitsPhone = phone.replace(/\D/g, "");
    if (!trimmedName && digitsPhone.length < 6) {
      setDuplicates([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const matches = await checkDuplicateParties({
          name: trimmedName || undefined,
          phone: digitsPhone.length >= 6 ? phone : undefined,
          exclude_id: initial?.id,
        });
        setDuplicates(matches);
      } catch {
        // Non-blocking warning check
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [name, phone, initial?.id]);

  function toggleType(t: PartyType) {
    setPartyTypes((prev) => {
      if (prev.includes(t)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== t);
      }
      return [...prev, t];
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Firm name is required.");
      return;
    }

    let creditLimitPaise: number | null = null;
    let commissionBps: number | null = null;
    const parsedDays = Number(creditDays);

    if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 365) {
      setError("Max credit days must be between 0 and 365.");
      return;
    }

    try {
      if (mode === "create") {
        creditLimitPaise = parseRupeesToPaise(creditLimit);
      }
      commissionBps = parsePercentToBps(commissionPct);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid numeric input");
      return;
    }

    await onSubmit({
      name: name.trim(),
      contact_person: contactPerson.trim() || null,
      phone: phone.trim() || null,
      city: city.trim() || null,
      gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
      party_types: partyTypes,
      primary_broker_id: primaryBrokerId || null,
      commission_bps: commissionBps,
      ...(mode === "create" ? { credit_limit_paise: creditLimitPaise } : {}),
      default_credit_days: parsedDays,
      preferred_language: preferredLanguage,
    });
  }

  const brokerOptions = [
    { value: "", label: "Direct (No broker)" },
    ...brokers
      .filter((b) => b.id !== initial?.id)
      .map((b) => ({
        value: b.id,
        label: b.city ? `${b.name} (${b.city})` : b.name,
      })),
  ];

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {duplicates.length > 0 ? (
        <div
          role="alert"
          className="border border-alert bg-paper px-4 py-3 text-[13px] text-alert"
        >
          <p className="micro-label text-alert">Possible Duplicate Party</p>
          <ul className="mt-1.5 space-y-1">
            {duplicates.map((dup) => (
              <li key={dup.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium text-ink">{dup.name}</span>
                  {dup.phone ? ` · ${dup.phone}` : ""}
                  {dup.city ? ` · ${dup.city}` : ""} (matched{" "}
                  {dup.matched_on.join(", ")})
                </span>
                <Link
                  href={`/parties/${dup.id}`}
                  className="micro-label text-cobalt underline"
                >
                  View
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Field
        label="Firm Name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Shree Radhe Sarees"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Contact Person"
          value={contactPerson}
          onChange={(e) => setContactPerson(e.target.value)}
          placeholder="e.g. Ramesh Bhai"
        />
        <Field
          label="Phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="e.g. 9825012345"
        />
      </div>

      <div className="space-y-1.5">
        <p className="micro-label text-ink">Party Type (select one or more)</p>
        <div className="flex flex-wrap gap-2">
          {ALL_TYPES.map((t) => {
            const active = partyTypes.includes(t);
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleType(t)}
                aria-pressed={active}
                className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt"
              >
                <Tag
                  tone={active ? "cobalt" : "default"}
                  className={active ? "bg-cobalt !text-white" : ""}
                >
                  {PARTY_TYPE_LABELS[t]}
                </Tag>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="City"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="Surat, Ahmedabad, Jetpur..."
        />
        <Field
          label="GSTIN (Optional)"
          value={gstin}
          onChange={(e) => setGstin(e.target.value)}
          placeholder="24ABCDE1234F1Z5"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="Primary Broker"
          value={primaryBrokerId}
          onChange={(e) => setPrimaryBrokerId(e.target.value)}
          options={brokerOptions}
        />
        <Field
          label="Broker Commission %"
          inputMode="decimal"
          value={commissionPct}
          onChange={(e) => setCommissionPct(e.target.value)}
          placeholder="e.g. 1.5"
          hint="Stored as integer basis points"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {mode === "create" ? (
          <Field
            label="Credit Limit (₹)"
            inputMode="numeric"
            value={creditLimit}
            onChange={(e) => setCreditLimit(e.target.value)}
            placeholder="e.g. 500000"
          />
        ) : null}
        <Field
          label="Max Credit Days"
          type="number"
          min={0}
          max={365}
          value={creditDays}
          onChange={(e) => setCreditDays(e.target.value)}
        />
      </div>

      <Select
        label="Preferred Language"
        value={preferredLanguage}
        onChange={(e) => setPreferredLanguage(e.target.value as LanguageCode)}
        options={[
          { value: "en", label: "English" },
          { value: "hi", label: "Hindi (हिन्दी)" },
          { value: "gu", label: "Gujarati (ગુજરાતી)" },
        ]}
      />

      {error ? <p className="text-[13px] text-alert">{error}</p> : null}

      <div className="flex gap-3 pt-2">
        <Button type="submit" variant="primary" fullWidth disabled={submitting}>
          {submitting
            ? "Saving..."
            : mode === "create"
              ? "Add Party"
              : "Save Changes"}
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
