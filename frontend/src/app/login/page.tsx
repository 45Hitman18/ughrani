"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Field, ThemeToggle } from "@/components/ui";
import { forgotPassword, login, resetPassword, signup } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("Surat");
  const [fullName, setFullName] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get("mode");
    const urlToken = params.get("token");
    if (urlMode === "forgot" || urlToken) {
      setMode("forgot");
      if (urlToken) {
        setResetToken(urlToken);
        setResetMsg("Reset link verified — enter your new password below.");
      }
    }
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
        router.push("/calls");
      } else if (mode === "signup") {
        await signup({
          business_name: businessName,
          city,
          full_name: fullName,
          email,
          password,
        });
        router.push("/calls");
      } else if (!resetToken) {
        const res = await forgotPassword(email);
        setResetMsg(res.message);
        if (res.dev_reset_token) {
          setResetToken(res.dev_reset_token);
        }
      } else {
        await resetPassword(resetToken, newPassword);
        setResetMsg("Password reset. Please sign in with your new password.");
        setMode("login");
        setPassword("");
        setResetToken("");
        setNewPassword("");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Authentication failed.";
      if (
        msg.toLowerCase().includes("failed to fetch") &&
        typeof window !== "undefined" &&
        !window.location.hostname.includes("localhost") &&
        !window.location.hostname.includes("127.0.0.1")
      ) {
        setError(
          "Backend API is not connected yet. Host backend/ (e.g. Render or Railway) and set NEXT_PUBLIC_API_URL in Vercel Environment Variables.",
        );
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper text-ink lg:grid lg:h-screen lg:grid-cols-[1.08fr_0.92fr] lg:overflow-hidden">
      {/* Left Cinematic Visual Panel (matches landing page) */}
      <aside className="relative hidden overflow-hidden bg-[#15120F] text-[#F2EEE8] lg:flex lg:h-screen lg:flex-col lg:justify-between lg:p-10">
        <img
          src="/images/band-textile.jpg"
          alt="Stacked textile bolts inside a sunlit gallery"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-70 transition-transform duration-[1800ms] ease-editorial hover:scale-105"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(21,18,15,0.65) 0%, rgba(21,18,15,0.35) 45%, rgba(21,18,15,0.88) 100%)",
          }}
        />

        {/* Top wave brand */}
        <div className="relative z-10 flex items-center justify-between">
          <Link
            href="/cliff-house.html"
            className="inline-flex items-center gap-2.5 text-[#F2EEE8] transition-opacity hover:opacity-80"
          >
            <svg
              width="28"
              height="16"
              viewBox="0 0 26 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M1 9c3-5 5-5 8 0s5 5 8 0 5-5 8 0" />
            </svg>
            <span className="text-[16px] font-medium tracking-[-0.01em]">
              Ughrani
            </span>
          </Link>
          <Link
            href="/cliff-house.html"
            className="rounded-full border border-[rgba(242,238,232,0.22)] bg-[rgba(30,25,21,0.75)] px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[#F2EEE8] backdrop-blur-md transition-colors hover:bg-[#F2EEE8] hover:text-[#15120F]"
          >
            Landing Page
          </Link>
        </div>

        {/* Bottom editorial headline */}
        <div className="relative z-10 space-y-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-[#C07A58]">
            Surat · Ahmedabad · Jetpur · Bhilwara
          </p>
          <h2 className="font-sans text-[clamp(34px,3.6vw,52px)] font-medium leading-[1.03] tracking-[-0.03em] text-[#F2EEE8]">
            <span className="title-mask">
              <span className="title-reveal" style={{ animationDelay: "80ms" }}>
                Long credit chased.
              </span>
            </span>
            <span className="title-mask mt-1">
              <span
                className="title-reveal text-[#C07A58]"
                style={{ animationDelay: "180ms" }}
              >
                Every metre tracked.
              </span>
            </span>
          </h2>
          <p
            className="max-w-md text-[14.5px] leading-relaxed text-[#F2EEE8]/75 landing-fade"
            style={{ animationDelay: "280ms" }}
          >
            A phone-first collection and job-work ledger built to work alongside
            Tally — integer paise, Decimal shrinkage, and 10-second entry.
          </p>

          <div
            className="grid grid-cols-3 border-t border-[rgba(242,238,232,0.18)] pt-5 text-[12px] landing-fade"
            style={{ animationDelay: "380ms" }}
          >
            <div>
              <b className="block text-[20px] font-medium text-[#F2EEE8]">&lt; 15s</b>
              <span className="text-[10px] uppercase tracking-[0.18em] text-[#F2EEE8]/60">
                Bill entry
              </span>
            </div>
            <div>
              <b className="block text-[20px] font-medium text-[#F2EEE8]">45–120d</b>
              <span className="text-[10px] uppercase tracking-[0.18em] text-[#F2EEE8]/60">
                Credit cycle
              </span>
            </div>
            <div>
              <b className="block text-[20px] font-medium text-[#C07A58]">EN·HI·GU</b>
              <span className="text-[10px] uppercase tracking-[0.18em] text-[#F2EEE8]/60">
                WhatsApp
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Auth Form Panel */}
      <main className="relative flex min-h-screen flex-col justify-between px-5 py-4 sm:px-10 lg:h-screen lg:min-h-0 lg:overflow-y-auto lg:px-12 lg:py-5">
        {/* Top mobile bar / theme toggle */}
        <div className="flex items-center justify-between">
          <Link
            href="/cliff-house.html"
            className="inline-flex items-center gap-2 text-ink lg:invisible"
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
            <span className="text-[15px] font-medium">Ughrani</span>
          </Link>

          <div className="flex items-center gap-2 rounded-full border border-[rgba(242,238,232,0.14)] bg-[rgba(30,25,21,0.94)] px-2 py-1">
            <ThemeToggle />
          </div>
        </div>

        {/* Form card */}
        <div
          className="mx-auto my-3 w-full max-w-md space-y-4 rounded-[18px] border border-rule bg-sheet p-5 landing-fade sm:p-6"
          style={{ animationDelay: "120ms" }}
        >
          <div className="space-y-1">
            <p className="micro-label text-cobalt">
              {mode === "login"
                ? "Welcome Back"
                : mode === "signup"
                  ? "New Business Account"
                  : "Password Recovery"}
            </p>
            <h1 className="font-sans text-[26px] font-medium leading-[1.05] tracking-[-0.03em] text-ink sm:text-[30px]">
              {mode === "login"
                ? "Sign in to Ughrani"
                : mode === "signup"
                  ? "Create your ledger"
                  : "Reset your password"}
            </h1>
            <p className="text-[12.5px] text-muted sm:text-[13px]">
              {mode === "login"
                ? "Continue to today's call list, bills, cheques, and mill challans."
                : mode === "signup"
                  ? "Set up your business and owner account in under a minute."
                  : "Enter your account email to receive a one-time reset token."}
            </p>
          </div>

          {/* Animated pill switcher */}
          <div className="grid grid-cols-2 rounded-full border border-rule bg-paper p-1">
            {(["login", "signup"] as const).map((tab) => {
              const active = mode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setMode(tab);
                    setError(null);
                    setResetMsg(null);
                  }}
                  className={`h-[34px] rounded-full text-[11.5px] font-semibold uppercase tracking-[0.09em] transition-all duration-200 ease-editorial ${
                    active
                      ? "bg-cobalt text-[#15120F]"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {tab === "login" ? "Sign In" : "Sign Up"}
                </button>
              );
            })}
          </div>

          <form
            key={mode}
            onSubmit={handleSubmit}
            className="space-y-3 landing-fade"
            style={{ animationDelay: "40ms" }}
          >
            {mode === "signup" ? (
              <>
                <Field
                  label="Business Name"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Shree Laxmi Textiles"
                />
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Owner Name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajeshbhai Desai"
                  />
                  <Field
                    label="City"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Surat"
                  />
                </div>
              </>
            ) : null}

            <Field
              label="Email"
              type="email"
              autoComplete={mode === "signup" ? "off" : "email"}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@shreelaxmitextiles.in"
            />
            {mode !== "forgot" ? (
              <Field
                label="Password"
                type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            ) : resetMsg || resetToken ? (
              <>
                <Field
                  label="Reset Token (auto-filled in dev)"
                  autoComplete="off"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste reset token"
                />
                <Field
                  label="New Password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </>
            ) : null}

            {resetMsg ? (
              <p className="rounded-[10px] border border-cobalt/40 bg-cobalt/10 px-3.5 py-2 text-[12.5px] text-cobalt">
                {resetMsg}
              </p>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="rounded-[10px] border border-alert/40 bg-alert/10 px-3.5 py-2.5 text-[13px] text-alert"
              >
                {error}
              </div>
            ) : null}

            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting
                ? "Please wait..."
                : mode === "login"
                  ? "Sign In →"
                  : mode === "signup"
                    ? "Create Account →"
                    : resetToken
                      ? "Reset Password →"
                      : "Request Reset Token"}
            </Button>
          </form>

          {mode === "forgot" ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                  setResetMsg(null);
                  setResetToken("");
                  setNewPassword("");
                }}
                className="micro-label text-cobalt hover:underline"
              >
                ← Back to Sign In
              </button>
            </div>
          ) : null}

          {mode === "login" ? (
            <div className="space-y-2">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setMode("forgot");
                    setError(null);
                    setResetMsg(null);
                  }}
                  className="micro-label text-muted hover:text-cobalt"
                >
                  Forgot password?
                </button>
              </div>
              <div className="rounded-[12px] border border-rule bg-paper px-4 py-3 text-[12px] text-muted">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="micro-label text-ink">Demo Owner Login</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail("owner@shreelaxmitextiles.in");
                      setPassword("OwnerPass#2026");
                      setError(null);
                    }}
                    className="micro-label text-cobalt hover:underline"
                  >
                    Auto-fill →
                  </button>
                </div>
                <p className="mt-1 tabular-nums">
                  owner@shreelaxmitextiles.in · OwnerPass#2026
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer note */}
        <p className="text-center text-[11px] uppercase tracking-[0.14em] text-muted">
          Works alongside Tally · No GST filing · No payroll
        </p>
      </main>
    </div>
  );
}
