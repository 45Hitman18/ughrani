"use client";

import { useEffect, useState } from "react";
import { Button, Drawer } from "@/components/ui";
import { getMorningDigest, type MorningDigest } from "@/lib/api";

interface MorningDigestDrawerProps {
  open: boolean;
  onClose: () => void;
  onNotify: (message: string, tone?: "cobalt" | "alert") => void;
}

export function MorningDigestDrawer({
  open,
  onClose,
  onNotify,
}: MorningDigestDrawerProps) {
  const [digest, setDigest] = useState<MorningDigest | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    getMorningDigest()
      .then((res) => setDigest(res))
      .catch((err) => {
        onNotify(
          err instanceof Error ? err.message : "Could not load digest",
          "alert",
        );
      })
      .finally(() => setLoading(false));
  }, [open, onNotify]);

  async function handleCopy() {
    if (!digest) return;
    await navigator.clipboard?.writeText(digest.text);
    onNotify("Morning digest copied!", "cobalt");
  }

  const waUrl = digest
    ? `https://wa.me/?text=${encodeURIComponent(digest.text)}`
    : "#";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Daily Morning Digest"
      subtitle="Top 5 calls, cheques due in 2 days, bounced PDCs, and late mill challans."
    >
      {loading ? (
        <p className="py-8 text-center text-[13px] text-muted">
          Preparing summary...
        </p>
      ) : digest ? (
        <div className="space-y-4">
          <pre className="whitespace-pre-wrap rounded-[10px] border border-rule bg-paper p-4 font-sans text-[13.5px] leading-relaxed text-ink">
            {digest.text}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" onClick={() => void handleCopy()}>
              Copy Digest
            </Button>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-[44px] items-center rounded-full border border-cobalt bg-cobalt/10 px-4 text-[13.5px] font-medium text-cobalt hover:bg-cobalt hover:text-white"
            >
              Send on WhatsApp
            </a>
          </div>
        </div>
      ) : (
        <p className="py-8 text-center text-[13px] text-muted">
          No digest available.
        </p>
      )}
    </Drawer>
  );
}
