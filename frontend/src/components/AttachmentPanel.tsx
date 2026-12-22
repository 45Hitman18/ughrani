"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Tag } from "@/components/ui/Tag";
import {
  AttachmentCategory,
  AttachmentEntityType,
  AttachmentItem,
  getAttachmentFileUrl,
  listAttachments,
  uploadAttachment,
  voidAttachment,
} from "@/lib/api";

interface AttachmentPanelProps {
  entityType: AttachmentEntityType;
  entityId: string;
  defaultCategory?: AttachmentCategory;
  isOwner?: boolean;
  onNotify?: (msg: string, tone?: "default" | "cobalt" | "alert") => void;
}

const CATEGORY_LABELS: Record<AttachmentCategory, string> = {
  lr_bilty: "LR / Bilty",
  challan: "Delivery Challan",
  damaged_cloth: "Damaged Cloth",
  other: "Other Proof",
};

export function AttachmentPanel({
  entityType,
  entityId,
  defaultCategory = "lr_bilty",
  isOwner = false,
  onNotify,
}: AttachmentPanelProps) {
  const [items, setItems] = useState<AttachmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<AttachmentCategory>(defaultCategory);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const data = await listAttachments(entityType, entityId);
      setItems(data);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [entityType, entityId]);

  async function handleUpload() {
    if (!file) {
      onNotify?.("Choose or snap a photo first", "alert");
      return;
    }
    setUploading(true);
    try {
      await uploadAttachment({
        entityType,
        entityId,
        category,
        caption: caption.trim() || undefined,
        file,
      });
      setFile(null);
      setCaption("");
      onNotify?.("Proof attached", "cobalt");
      await refresh();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Upload failed", "alert");
    } finally {
      setUploading(false);
    }
  }

  async function handleVoid(id: string) {
    const reason = window.prompt("Reason for voiding this attachment?");
    if (!reason || !reason.trim()) return;
    try {
      await voidAttachment(id, reason.trim());
      onNotify?.("Attachment voided", "cobalt");
      await refresh();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Void failed", "alert");
    }
  }

  return (
    <div className="border-t border-[var(--rule)] pt-4 space-y-4">
      <div className="flex items-center justify-between">
        <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
          Proof Attachments ({items.length})
        </span>
      </div>

      <div className="space-y-3 border border-[var(--rule)] bg-[var(--paper)] p-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value as AttachmentCategory)}
            options={[
              { value: "lr_bilty", label: "LR / Bilty" },
              { value: "challan", label: "Delivery Challan" },
              { value: "damaged_cloth", label: "Damaged Cloth" },
              { value: "other", label: "Other Proof" },
            ]}
          />
          <Field
            label="Caption (optional)"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="e.g. VRL bilty stamped"
          />
        </div>

        <label className="block cursor-pointer border border-dashed border-[var(--rule)] bg-[var(--sheet)] px-3 py-3 text-center text-sm">
          <input
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {file ? (
            <span className="font-medium text-[var(--cobalt)]">
              Ready: {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
            </span>
          ) : (
            <span className="text-[var(--muted)]">
              Tap to snap photo or choose image / PDF (max 10 MB)
            </span>
          )}
        </label>

        <Button
          type="button"
          variant="primary"
          disabled={!file || uploading}
          onClick={() => void handleUpload()}
        >
          {uploading ? "Uploading..." : "Attach Proof"}
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--muted)]">Loading attachments...</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">No photos or PDFs attached yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {items.map((att) => {
            const url = getAttachmentFileUrl(att.id);
            const isImg = att.content_type.startsWith("image/");
            return (
              <div
                key={att.id}
                className="flex flex-col gap-2 border border-[var(--rule)] bg-[var(--sheet)] p-2.5"
              >
                {isImg ? (
                  <a href={url} target="_blank" rel="noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={att.caption || att.file_name}
                      className="h-32 w-full object-cover border border-[var(--rule)]"
                    />
                  </a>
                ) : (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-20 items-center justify-center border border-[var(--rule)] bg-[var(--paper)] text-xs font-medium text-[var(--cobalt)]"
                  >
                    Open PDF: {att.file_name}
                  </a>
                )}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Tag tone="cobalt">{CATEGORY_LABELS[att.category]}</Tag>
                    <p className="mt-1 truncate text-xs text-[var(--ink)]">
                      {att.caption || att.file_name}
                    </p>
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleVoid(att.id)}
                      className="text-[11px] uppercase tracking-[0.08em] text-[var(--alert)] hover:underline"
                    >
                      Void
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
