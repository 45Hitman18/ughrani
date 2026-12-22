"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const saved = document.documentElement.dataset.theme;
    if (saved === "dark" || saved === "light") {
      setTheme(saved);
    }
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("ughrani-theme", next);
    } catch {
      // ignore storage errors
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className="inline-flex h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[rgba(242,238,232,0.18)] bg-white/10 px-3 text-[12px] font-medium text-[#F2EEE8] transition-colors duration-200 ease-editorial hover:bg-white/20"
    >
      <span aria-hidden="true">{mounted && theme === "dark" ? "☀" : "☾"}</span>
      <span className="hidden md:inline">
        {mounted && theme === "dark" ? "Light" : "Dark"}
      </span>
    </button>
  );
}
