"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import en from "./en.json";
import hi from "./hi.json";
import gu from "./gu.json";

export type UILanguage = "en" | "hi" | "gu";
type Dict = typeof en;

const DICTS: Record<UILanguage, Dict> = { en, hi, gu };

interface I18nContextValue {
  lang: UILanguage;
  setLang: (lang: UILanguage) => void;
  t: (key: keyof Dict) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "en",
  setLang: () => {},
  t: (key) => en[key],
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UILanguage>("en");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ughrani-lang");
      if (saved === "en" || saved === "hi" || saved === "gu") {
        setLangState(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function setLang(next: UILanguage) {
    setLangState(next);
    try {
      window.localStorage.setItem("ughrani-lang", next);
    } catch {
      // ignore storage errors
    }
  }

  return (
    <I18nContext.Provider
      value={{
        lang,
        setLang,
        t: (key) => DICTS[lang][key] ?? en[key],
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
