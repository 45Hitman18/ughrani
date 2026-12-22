"use client";

import { useEffect, useState } from "react";
import { Button, Drawer, Select, Tag } from "@/components/ui";
import {
  createBrokerPortalLink,
  listBrokerPortalLinks,
  revokeBrokerPortalLink,
  type BrokerPortalLinkItem,
} from "@/lib/api";
import { formatDateDDMMMYYYY } from "@/lib/format";

interface BrokerPortalDrawerProps {
  open: boolean;
  onClose: () => void;
  brokerId: string;
  brokerName: string;
  phone?: string | null;
  onNotify: (message: string, tone?: "cobalt" | "alert") => void;
}

export function BrokerPortalDrawer({
  open,
  onClose,
  brokerId,
  brokerName,
  phone,
  onNotify,
}: BrokerPortalDrawerProps) {
  const [days, setDays] = useState("14");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<BrokerPortalLinkItem[]>([]);
  const [latestUrl, setLatestUrl] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await listBrokerPortalLinks(brokerId);
      setLinks(data);
    } catch {
      setLinks([]);
    }
  }

  useEffect(() => {
    if (open) void refresh();
  }, [open, brokerId]);

  async function handleCreate() {
    setBusy(true);
    try {
      const created = await createBrokerPortalLink(brokerId, Number(days));
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${created.portal_path}`
          : created.portal_path;
      setLatestUrl(fullUrl);
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      onNotify("Broker portal link created & copied!", "cobalt");
      await refresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not create portal link",
        "alert",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(linkId: string) {
    try {
      await revokeBrokerPortalLink(linkId);
      onNotify("Portal link revoked", "cobalt");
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
          `Namaste ${brokerName}, here is your scoped overdue & commission link (valid ${days} days): ${latestUrl}`,
        )}`
      : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Broker Portal Link"
      subtitle="Read-only view scoped strictly to this dalal's buyers and commission."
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
            {busy ? "Creating..." : "Create & Copy Portal Link"}
          </Button>
        </div>

        {latestUrl && (
          <div className="space-y-2 border border-cobalt bg-sheet p-3">
            <p className="micro-label text-cobalt">Active Portal Link</p>
            <p className="break-all text-xs text-ink">{latestUrl}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(latestUrl);
                  onNotify("Copied!", "cobalt");
                }}
              >
                Copy
              </Button>
              <a
                href={latestUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-[44px] items-center rounded-full border border-rule px-4 text-[13px] font-medium text-ink hover:border-cobalt hover:text-cobalt"
              >
                Preview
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
          <p className="micro-label text-muted">Recent Portal Links</p>
          {links.length === 0 ? (
            <p className="text-xs text-muted">No portal links created yet.</p>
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
