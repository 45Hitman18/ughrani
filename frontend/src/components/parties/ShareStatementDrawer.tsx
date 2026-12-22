"use client";

import { useEffect, useState } from "react";
import { Button, Drawer, Select, Tag } from "@/components/ui";
import {
  createPartyShareLink,
  listPartyShareLinks,
  revokePartyShareLink,
  type ShareLinkItem,
} from "@/lib/api";
import { formatDateDDMMMYYYY } from "@/lib/format";

interface ShareStatementDrawerProps {
  open: boolean;
  onClose: () => void;
  partyId: string;
  partyName: string;
  phone?: string | null;
  onNotify: (message: string, tone?: "cobalt" | "alert") => void;
}

export function ShareStatementDrawer({
  open,
  onClose,
  partyId,
  partyName,
  phone,
  onNotify,
}: ShareStatementDrawerProps) {
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<ShareLinkItem[]>([]);
  const [latestUrl, setLatestUrl] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await listPartyShareLinks(partyId);
      setLinks(data);
    } catch {
      setLinks([]);
    }
  }

  useEffect(() => {
    if (open) {
      void refresh();
    }
  }, [open, partyId]);

  async function handleCreate() {
    setBusy(true);
    try {
      const created = await createPartyShareLink(partyId, Number(days));
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${created.share_path}`
          : created.share_path;
      setLatestUrl(fullUrl);
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(fullUrl).catch(() => undefined);
      }
      onNotify("Share link created & copied!", "cobalt");
      await refresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not create link",
        "alert",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(linkId: string) {
    try {
      await revokePartyShareLink(linkId);
      onNotify("Share link revoked", "cobalt");
      await refresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not revoke link",
        "alert",
      );
    }
  }

  const digits = (phone || "").replace(/\D/g, "");
  const waNumber = digits.length === 10 ? `91${digits}` : digits;
  const waUrl =
    latestUrl && waNumber
      ? `https://wa.me/${waNumber}?text=${encodeURIComponent(
          `Namaste ${partyName}, here is your read-only khata statement (valid for ${days} days): ${latestUrl}`,
        )}`
      : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Share Statement Link"
      subtitle="Read-only web khata that expires automatically."
    >
      <div className="space-y-5">
        <div className="space-y-3 border border-rule bg-paper p-4">
          <Select
            label="Link Expiry"
            value={days}
            onChange={(e) => setDays(e.target.value)}
            options={[
              { value: "7", label: "7 days" },
              { value: "14", label: "14 days" },
              { value: "30", label: "30 days" },
            ]}
          />
          <Button
            type="button"
            variant="primary"
            fullWidth
            disabled={busy}
            onClick={() => void handleCreate()}
          >
            {busy ? "Creating..." : "Create & Copy Share Link"}
          </Button>
        </div>

        {latestUrl && (
          <div className="space-y-2 border border-cobalt bg-sheet p-3">
            <p className="micro-label text-cobalt">Latest Active Link</p>
            <p className="break-all text-xs text-ink">{latestUrl}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(latestUrl);
                  onNotify("Copied to clipboard", "cobalt");
                }}
              >
                Copy Link
              </Button>
              <a
                href={latestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-[44px] items-center rounded-full border border-rule px-4 text-[13px] font-medium text-ink hover:border-cobalt hover:text-cobalt"
              >
                Open Preview
              </a>
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-[44px] items-center rounded-full border border-cobalt bg-cobalt/10 px-4 text-[13px] font-medium text-cobalt hover:bg-cobalt hover:text-white"
                >
                  Send on WhatsApp
                </a>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <p className="micro-label text-muted">Recent Share Links</p>
          {links.length === 0 ? (
            <p className="text-xs text-muted">No share links generated yet.</p>
          ) : (
            <div className="divide-y divide-rule/40 border border-rule bg-sheet">
              {links.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Tag
                        tone={
                          l.status === "active"
                            ? "cobalt"
                            : l.status === "revoked"
                              ? "alert"
                              : "muted"
                        }
                      >
                        {l.status}
                      </Tag>
                      <span className="text-muted tabular-nums">
                        {l.view_count} view{l.view_count === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="mt-1 text-muted">
                      Expires {formatDateDDMMMYYYY(l.expires_at.slice(0, 10))}
                    </p>
                  </div>
                  {l.status === "active" && (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(l.id)}
                      className="text-[11px] font-semibold uppercase tracking-[0.08em] text-alert hover:underline"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
}
