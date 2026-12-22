"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useI18n, type UILanguage } from "@/lib/i18n";

export function MobileNav() {
  const pathname = usePathname();
  const { t, lang, setLang } = useI18n();
  const [addOpen, setAddOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  if (pathname === "/login" || pathname === "/") return null;

  const isActive = (href: string) =>
    href === "/calls" ? pathname === "/calls" : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      {/* Quick Add Sheet */}
      {addOpen ? (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 md:hidden" onClick={() => setAddOpen(false)}>
          <div
            className="w-full rounded-t-[20px] border-t border-rule bg-sheet p-5 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="micro-label mb-3 text-muted">{t("quickAdd.title")}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { href: "/bills", label: t("quickAdd.bill") },
                { href: "/payments", label: t("quickAdd.payment") },
                { href: "/calls", label: t("quickAdd.call") },
                { href: "/job-work", label: t("quickAdd.challan") },
              ].map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setAddOpen(false)}
                  className="flex h-[52px] items-center justify-center rounded-[12px] border border-rule bg-paper px-3 text-[14px] font-medium text-ink transition-colors active:bg-cobalt active:text-[#15120F]"
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* More Sheet */}
      {moreOpen ? (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 md:hidden" onClick={() => setMoreOpen(false)}>
          <div
            className="w-full space-y-4 rounded-t-[20px] border-t border-rule bg-sheet p-5 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="micro-label text-muted">{t("nav.more")}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { href: "/dashboard", label: t("nav.dashboard") },
                { href: "/cheques", label: t("nav.cheques") },
                { href: "/job-work", label: t("nav.jobWork") },
                { href: "/profile", label: t("nav.profile") },
                { href: "/payments", label: t("nav.payments") },
                { href: "/styleguide", label: "Styleguide" },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className="flex h-[46px] items-center justify-center rounded-[12px] border border-rule bg-paper px-3 text-[14px] font-medium text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-rule pt-3">
              <span className="micro-label text-muted">Language</span>
              <div className="flex gap-1.5">
                {(["en", "hi", "gu"] as UILanguage[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`h-[34px] rounded-full border px-3 text-[12px] font-medium uppercase ${
                      lang === code
                        ? "border-cobalt bg-cobalt text-[#15120F]"
                        : "border-rule bg-paper text-ink"
                    }`}
                  >
                    {code === "en" ? "EN" : code === "hi" ? "हि" : "ગુ"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Fixed 360px-safe Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-rule bg-sheet/95 px-2 py-2 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-center gap-1">
          <Link
            href="/calls"
            className={`flex h-[44px] flex-col items-center justify-center rounded-[10px] text-[10.5px] font-medium ${
              isActive("/calls") ? "text-cobalt" : "text-muted"
            }`}
          >
            {t("nav.today")}
          </Link>
          <Link
            href="/bills"
            className={`flex h-[44px] flex-col items-center justify-center rounded-[10px] text-[10.5px] font-medium ${
              isActive("/bills") ? "text-cobalt" : "text-muted"
            }`}
          >
            {t("nav.bills")}
          </Link>
          <div className="flex justify-center">
            <button
              type="button"
              aria-label={t("quickAdd.title")}
              onClick={() => {
                setMoreOpen(false);
                setAddOpen((v) => !v);
              }}
              className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-cobalt text-[24px] font-light leading-none text-[#15120F]"
            >
              +
            </button>
          </div>
          <Link
            href="/parties"
            className={`flex h-[44px] flex-col items-center justify-center rounded-[10px] text-[10.5px] font-medium ${
              isActive("/parties") ? "text-cobalt" : "text-muted"
            }`}
          >
            {t("nav.parties")}
          </Link>
          <button
            type="button"
            onClick={() => {
              setAddOpen(false);
              setMoreOpen((v) => !v);
            }}
            className="flex h-[44px] flex-col items-center justify-center rounded-[10px] text-[10.5px] font-medium text-muted"
          >
            {t("nav.more")}
          </button>
        </div>
      </nav>
    </>
  );
}
