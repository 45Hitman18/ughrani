"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GlobalSearchModal } from "@/components/GlobalSearchModal";
import { logout } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ThemeToggle } from "./ThemeToggle";

export interface TopBarProps {
  backHref?: string;
  backLabel?: string;
  wordmark?: string;
  rightLabel?: string;
  hideNav?: boolean;
}

const NAV_ITEMS = [
  { href: "/calls", key: "nav.calls" as const },
  { href: "/dashboard", key: "nav.dashboard" as const },
  { href: "/parties", key: "nav.parties" as const },
  { href: "/bills", key: "nav.bills" as const },
  { href: "/payments", key: "nav.payments" as const },
  { href: "/cheques", key: "nav.cheques" as const },
  { href: "/job-work", key: "nav.jobWork" as const },
  { href: "/profile", key: "nav.profile" as const },
];

export function TopBar({
  wordmark = "Ughrani",
  hideNav = false,
}: TopBarProps) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hideNav) return;
    const nav = navRef.current;
    if (!nav) return;

    // Restore saved scroll position so switching sections doesn't jump back to start
    try {
      const saved = sessionStorage.getItem("ughrani-nav-scroll");
      if (saved !== null) {
        nav.scrollLeft = Number(saved);
      }
    } catch {
      // ignore storage errors
    }

    // Ensure the active pill is always visible (centered only if clipped/off-screen)
    const activeEl = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeEl) {
      const navRect = nav.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();
      if (elRect.left < navRect.left || elRect.right > navRect.right) {
        activeEl.scrollIntoView({
          behavior: "instant" as ScrollBehavior,
          block: "nearest",
          inline: "center",
        });
      }
    }
  }, [pathname, hideNav]);

  useEffect(() => {
    if (hideNav) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hideNav]);

  async function handleLogout() {
    try {
      await logout();
    } finally {
      window.location.href = "/cliff-house.html";
    }
  }

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <header className="sticky top-0 z-30 px-3 pt-4 pb-2">
      <div className="mx-auto flex max-w-6xl items-center justify-center">
        <div className="flex max-w-full items-center gap-1 rounded-full border border-[rgba(242,238,232,0.14)] bg-[rgba(30,25,21,0.94)] py-[5px] pl-3.5 pr-[5px] text-[#F2EEE8] backdrop-blur-md">
          <Link
            href="/cliff-house.html"
            aria-label={wordmark}
            title="Open Landing Page"
            className="mr-2 flex shrink-0 items-center gap-2 pr-1 text-[#F2EEE8] transition-opacity hover:opacity-80"
          >
            <svg
              width="24"
              height="14"
              viewBox="0 0 26 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M1 9c3-5 5-5 8 0s5 5 8 0 5-5 8 0" />
            </svg>
            <span className="hidden font-sans text-[13px] font-medium tracking-[-0.01em] sm:inline">
              {wordmark}
            </span>
          </Link>

          {!hideNav ? (
            <nav
              ref={navRef}
              onScroll={(e) => {
                try {
                  sessionStorage.setItem(
                    "ughrani-nav-scroll",
                    String(e.currentTarget.scrollLeft),
                  );
                } catch {
                  // ignore storage errors
                }
              }}
              aria-label="Primary sections"
              className="flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {NAV_ITEMS.map((item) => {
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3 py-[7px] text-[12.5px] font-normal transition-all duration-200 ease-editorial ${
                      active
                        ? "bg-[#F2EEE8] font-medium text-[#2A211B]"
                        : "text-[#F2EEE8]/80 hover:bg-white/10 hover:text-[#F2EEE8]"
                    }`}
                  >
                    {t(item.key)}
                  </Link>
                );
              })}
            </nav>
          ) : null}

          <div className="ml-1 flex shrink-0 items-center gap-1.5 pl-1">
            {!hideNav ? (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search (Ctrl+K)"
                title="Quick Search (Ctrl+K)"
                className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-[rgba(242,238,232,0.18)] bg-transparent text-[#F2EEE8]/85 transition-colors duration-200 hover:bg-white/10 hover:text-[#F2EEE8]"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
              </button>
            ) : null}
            <ThemeToggle />
            {!hideNav ? (
              <button
                type="button"
                onClick={handleLogout}
                aria-label={t("nav.logout")}
                title={t("nav.logout")}
                className="inline-flex h-[32px] shrink-0 items-center whitespace-nowrap rounded-full border border-[rgba(242,238,232,0.18)] bg-transparent px-3 text-[12px] font-medium text-[#F2EEE8]/85 transition-colors duration-200 ease-editorial hover:border-[#E05A47]/60 hover:bg-[#E05A47]/20 hover:text-[#F2EEE8]"
              >
                {t("nav.logout")}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {!hideNav ? (
        <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      ) : null}
    </header>
  );
}
