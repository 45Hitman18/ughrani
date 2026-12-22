"use client";

import { useEffect, useState } from "react";
import { Button, Drawer, Select } from "@/components/ui";
import {
  getWhatsAppReminder,
  logWhatsAppReminderOpened,
  type LanguageCode,
  type WhatsAppReminder,
} from "@/lib/api";
import { formatINRFromPaise } from "@/lib/format";

export interface WhatsAppReminderDrawerProps {
  open: boolean;
  onClose: () => void;
  partyId: string;
  preferredLanguage?: LanguageCode;
  onLogged?: (recipient: "buyer" | "broker") => void;
}

function buildWaUrl(phone: string | null, message: string): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return full ? `https://wa.me/${full}?text=${encodeURIComponent(message)}` : "";
}

export function WhatsAppReminderDrawer({
  open,
  onClose,
  partyId,
  preferredLanguage = "en",
  onLogged,
}: WhatsAppReminderDrawerProps) {
  const [language, setLanguage] = useState<LanguageCode>(preferredLanguage);
  const [data, setData] = useState<WhatsAppReminder | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLanguage(preferredLanguage);
  }, [preferredLanguage, partyId]);

  useEffect(() => {
    if (!open || !partyId) return;
    let active = true;
    setLoading(true);
    getWhatsAppReminder(partyId, language)
      .then((res) => {
        if (!active) return;
        setData(res);
        setMessage(res.message);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, partyId, language]);

  async function handleOpen(recipient: "buyer" | "broker") {
    if (!data) return;
    const phone = recipient === "buyer" ? data.buyer_phone : data.broker_phone;
    const url = buildWaUrl(phone, message);
    if (!url) return;

    window.open(url, "_blank", "noopener,noreferrer");
    try {
      await logWhatsAppReminderOpened(partyId, recipient, language);
      onLogged?.(recipient);
    } catch {
      // non-blocking
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      subtitle="Opens wa.me · No auto-send"
      title="WhatsApp Reminder"
    >
      <div className="space-y-4">
        <Select
          label="Message Language"
          value={language}
          onChange={(e) => setLanguage(e.target.value as LanguageCode)}
          options={[
            { value: "en", label: "English" },
            { value: "hi", label: "Hindi (हिन्दी)" },
            { value: "gu", label: "Gujarati (ગુજરાતી)" },
          ]}
        />

        {data ? (
          <div className="flex flex-wrap gap-4 border border-rule bg-paper px-3.5 py-2.5 text-[13px] tabular-nums">
            <span>
              Total Due:{" "}
              <strong className="text-cobalt">
                {formatINRFromPaise(data.total_collectible_paise)}
              </strong>
            </span>
            {data.total_disputed_paise > 0 ? (
              <span className="text-alert">
                Disputed (excluded): {formatINRFromPaise(data.total_disputed_paise)}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="wa-message" className="micro-label text-ink">
            Editable Message
          </label>
          <textarea
            id="wa-message"
            rows={10}
            value={loading ? "Preparing reminder..." : message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-[2px] border border-rule bg-sheet p-3 text-[15px] leading-relaxed text-ink focus:border-cobalt focus:outline-none"
          />
        </div>

        <div className="space-y-2.5 pt-1">
          <Button
            variant="primary"
            fullWidth
            disabled={loading || !data?.buyer_phone}
            onClick={() => handleOpen("buyer")}
          >
            {data?.buyer_phone
              ? `Open WhatsApp (Buyer · ${data.buyer_phone})`
              : "No Buyer Phone Saved"}
          </Button>
          {data?.broker_phone ? (
            <Button
              variant="outline"
              fullWidth
              disabled={loading}
              onClick={() => handleOpen("broker")}
            >
              Send Copy to Broker ({data.broker_name ?? "Dalal"})
            </Button>
          ) : null}
        </div>
      </div>
    </Drawer>
  );
}
