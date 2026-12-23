"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  EmptyState,
  Field,
  Tag,
  Toast,
  TopBar,
} from "@/components/ui";
import {
  addMunimUser,
  ApiError,
  changePassword,
  getExportCsvUrl,
  getExportJsonUrl,
  getProfile,
  listBusinessUsers,
  logout,
  setUserActive,
  updateProfile,
  type CurrentUser,
  type ProfileData,
} from "@/lib/api";
import { useI18n, type UILanguage } from "@/lib/i18n";

export default function ProfilePage() {
  const router = useRouter();
  const { lang, setLang, t } = useI18n();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [team, setTeam] = useState<CurrentUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Profile fields
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessCity, setBusinessCity] = useState("");

  // Password change fields
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Add munim fields (owner only)
  const [munimName, setMunimName] = useState("");
  const [munimEmail, setMunimEmail] = useState("");
  const [munimPhone, setMunimPhone] = useState("");
  const [munimPassword, setMunimPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = await getProfile();
      setProfile(p);
      setFullName(p.user.full_name);
      setPhone(p.user.phone ?? "");
      setBusinessName(p.business_name);
      setBusinessCity(p.business_city ?? "");

      if (p.user.role === "owner") {
        try {
          setTeam(await listBusinessUsers());
        } catch {
          setTeam([p.user]);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to manage your profile.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load profile.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isOwner = profile?.user.role === "owner";

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        ...(isOwner
          ? {
              business_name: businessName.trim(),
              business_city: businessCity.trim(),
            }
          : {}),
      });
      setProfile(updated);
      setToast({ open: true, message: "Profile updated.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not save profile.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      setToast({
        open: true,
        message: "New password must be at least 8 characters.",
        tone: "alert",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setToast({
        open: true,
        message: "New passwords do not match.",
        tone: "alert",
      });
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setToast({ open: true, message: "Password updated.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message:
          err instanceof Error ? err.message : "Could not change password.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleUserStatus(member: CurrentUser) {
    const nextActive = !member.is_active;
    let reason = "";
    if (!nextActive) {
      const promptRes = window.prompt(
        `Reason for deactivating ${member.full_name}? (optional)`,
      );
      if (promptRes === null) return;
      reason = promptRes;
    }
    setBusy(true);
    try {
      const updated = await setUserActive(
        member.id,
        nextActive,
        reason.trim() || undefined,
      );
      setTeam((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setToast({
        open: true,
        message: nextActive
          ? `${member.full_name} reactivated.`
          : `${member.full_name} deactivated and signed out.`,
        tone: "cobalt",
      });
    } catch (err) {
      setToast({
        open: true,
        message:
          err instanceof Error ? err.message : "Could not update member status.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMunim(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await addMunimUser({
        full_name: munimName.trim(),
        email: munimEmail.trim(),
        phone: munimPhone.trim() || undefined,
        password: munimPassword,
      });
      setTeam((prev) => [...prev, created]);
      setMunimName("");
      setMunimEmail("");
      setMunimPhone("");
      setMunimPassword("");
      setToast({
        open: true,
        message: `Added munim ${created.full_name}.`,
        tone: "cobalt",
      });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not add munim.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await logout();
    } finally {
      window.location.href = "/cliff-house.html";
    }
  }

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar />

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 pb-24 sm:space-y-8 sm:px-4 md:px-8 md:py-10 md:pb-10">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-4 sm:pb-6">
          <div>
            <p className="micro-label mb-1.5 text-muted sm:mb-2">{t("profile.eyebrow")}</p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("profile.title")}</span>
            </h1>
          </div>
          {profile ? (
            <div className="flex items-center gap-2 sm:gap-3">
              <Tag tone={isOwner ? "cobalt" : "default"}>
                {profile.user.role}
              </Tag>
              <Button
                variant="outline"
                className="!h-[36px] !px-3 !text-[12px] sm:!h-[44px] sm:!px-5 sm:!text-[13.5px]"
                onClick={handleLogout}
              >
                {t("profile.signOut")}
              </Button>
            </div>
          ) : null}
        </header>

        {error ? (
          <EmptyState
            title="Sign in required"
            description={error}
            action={
              <Link href="/login">
                <Button variant="primary">Sign In</Button>
              </Link>
            }
          />
        ) : loading || !profile ? (
          <div className="rounded-[14px] border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading profile...
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid items-stretch gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-6">
                {/* Personal & Business details */}
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-4 rounded-[14px] border border-rule bg-sheet p-4 sm:space-y-5 sm:p-6"
                >
                  <div>
                    <h2 className="text-[16px] font-medium tracking-[-0.015em] text-ink sm:text-[18px]">
                      Account &amp; Business Details
                    </h2>
                    <p className="mt-1 text-[12px] text-muted sm:text-[13px]">
                      Signed in as <span className="text-ink">{profile.user.email}</span> ·{" "}
                      {profile.timezone} · {profile.currency}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <Field
                      label="Full Name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                    <Field
                      label="Phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 9825011001"
                    />
                    <Field
                      label="Business Name"
                      value={businessName}
                      disabled={!isOwner}
                      onChange={(e) => setBusinessName(e.target.value)}
                      hint={!isOwner ? "Only owner can edit business details" : undefined}
                    />
                    <Field
                      label="Business City"
                      value={businessCity}
                      disabled={!isOwner}
                      onChange={(e) => setBusinessCity(e.target.value)}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" disabled={busy}>
                      {busy ? "Saving..." : "Save Profile"}
                    </Button>
                  </div>
                </form>

                {/* Change Password */}
                <form
                  onSubmit={handleChangePassword}
                  className="space-y-4 rounded-[14px] border border-rule bg-sheet p-4 sm:space-y-5 sm:p-6"
                >
                  <div>
                    <h2 className="text-[16px] font-medium tracking-[-0.015em] text-ink sm:text-[18px]">
                      Change Password
                    </h2>
                    <p className="mt-1 text-[12px] text-muted sm:text-[13px]">
                      Use at least 8 characters. Password changes are recorded in AuditLog.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                    <div className="col-span-2 sm:col-span-1">
                      <Field
                        label="Current Password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                      />
                    </div>
                    <Field
                      label="New Password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <Field
                      label="Confirm New Password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" disabled={busy}>
                      Update Password
                    </Button>
                  </div>
                </form>

                {/* Interface Language */}
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-rule bg-sheet px-6 py-4">
                  <div>
                    <p className="text-[15px] font-medium text-ink">Interface Language</p>
                    <p className="text-[12px] text-muted">
                      English, Hindi, or Gujarati navigation labels.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {(["en", "hi", "gu"] as UILanguage[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setLang(code)}
                        className={`h-[36px] rounded-full border px-4 text-[12.5px] font-medium transition-colors ${
                          lang === code
                            ? "border-cobalt bg-cobalt text-[#15120F]"
                            : "border-rule bg-paper text-ink hover:border-cobalt"
                        }`}
                      >
                        {code === "en" ? "English" : code === "hi" ? "हिन्दी" : "ગુજરાતી"}
                      </button>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right column: Team / Add Munim (Owner Only) */}
              {isOwner ? (
                <section className="flex flex-col justify-between gap-4 rounded-[14px] border border-rule bg-sheet p-4 sm:gap-5 sm:p-6">
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-[18px] font-medium tracking-[-0.015em] text-ink">
                        Team Access (Owner Only)
                      </h2>
                      <p className="mt-1 text-[13px] text-muted">
                        Munims can add and edit entries, while only the owner can void
                        records, change credit limits, or export data.
                      </p>
                    </div>

                    <div className="divide-y divide-rule overflow-hidden rounded-[10px] border border-rule bg-paper">
                      {team.map((member) => (
                        <div
                          key={member.id}
                          className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px] ${
                            !member.is_active ? "opacity-65" : ""
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{member.full_name}</p>
                            <p className="truncate text-[12px] text-muted">
                              {member.email}
                              {member.phone ? ` · ${member.phone}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {!member.is_active ? <Tag tone="alert">Inactive</Tag> : null}
                            <Tag tone={member.role === "owner" ? "cobalt" : "default"}>
                              {member.role}
                            </Tag>
                            {member.role !== "owner" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleUserStatus(member)}
                                className={`micro-label hover:underline ${
                                  member.is_active ? "text-alert" : "text-cobalt"
                                }`}
                              >
                                {member.is_active ? "Deactivate" : "Reactivate"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form
                    onSubmit={handleAddMunim}
                    autoComplete="off"
                    className="space-y-4 border-t border-rule pt-5"
                  >
                    <p className="micro-label text-muted">Add Munim (Clerk)</p>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                      <Field
                        label="Name"
                        autoComplete="off"
                        required
                        value={munimName}
                        onChange={(e) => setMunimName(e.target.value)}
                        placeholder="e.g. Sureshbhai"
                      />
                      <Field
                        label="Email"
                        type="email"
                        autoComplete="off"
                        required
                        value={munimEmail}
                        onChange={(e) => setMunimEmail(e.target.value)}
                        placeholder="munim2@firm.in"
                      />
                      <Field
                        label="Phone (Optional)"
                        type="tel"
                        autoComplete="off"
                        value={munimPhone}
                        onChange={(e) => setMunimPhone(e.target.value)}
                        placeholder="9825011003"
                      />
                      <Field
                        label="Temporary Password"
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={munimPassword}
                        onChange={(e) => setMunimPassword(e.target.value)}
                        placeholder="Min 8 characters"
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" variant="outline" disabled={busy}>
                        + Add Munim
                      </Button>
                    </div>
                  </form>
                </section>
              ) : (
                <section className="rounded-[14px] border border-rule bg-sheet p-6">
                  <h2 className="text-[18px] font-medium tracking-[-0.015em] text-ink">
                    Role Permissions
                  </h2>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">
                    Signed in as <span className="text-ink">Munim</span>. You can add
                    and edit parties, bills, payments, disputes, cheques, and
                    job-work challans. Only the business owner can void records,
                    change credit limits, override overdue warnings, or manage team
                    access.
                  </p>
                </section>
              )}
            </div>

            {/* Full-width Owner Tools: Data Export, Import & Audit */}
            {isOwner ? (
              <section className="flex flex-col justify-between gap-4 rounded-[14px] border border-rule bg-sheet px-6 py-5 lg:flex-row lg:items-center">
                <div>
                  <p className="text-[15px] font-medium text-ink">
                    Data Export (Tally / Excel) &amp; Owner Tools
                  </p>
                  <p className="text-[12px] text-muted">
                    Download UTF-8 CSV sheets compatible with Excel &amp; Tally, import daybooks, or review the audit log.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(["bills", "payments", "parties", "challans"] as const).map((ds) => (
                    <a
                      key={ds}
                      href={getExportCsvUrl(ds)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-[38px] items-center rounded-full border border-rule bg-paper px-3.5 text-[12.5px] font-medium capitalize text-ink transition-colors hover:border-cobalt hover:text-cobalt"
                    >
                      {ds} CSV
                    </a>
                  ))}
                  <a
                    href={getExportJsonUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-[38px] items-center rounded-full border border-rule bg-paper px-3.5 text-[12.5px] font-medium text-ink transition-colors hover:border-cobalt hover:text-cobalt"
                  >
                    Full JSON
                  </a>
                  <Link
                    href="/import"
                    className="inline-flex h-[38px] items-center rounded-full border border-cobalt bg-cobalt/10 px-3.5 text-[12.5px] font-medium text-cobalt transition-colors hover:bg-cobalt hover:text-[#15120F]"
                  >
                    Import CSV →
                  </Link>
                  <Link
                    href="/audit-logs"
                    className="inline-flex h-[38px] items-center rounded-full border border-cobalt bg-cobalt/10 px-3.5 text-[12.5px] font-medium text-cobalt transition-colors hover:bg-cobalt hover:text-[#15120F]"
                  >
                    Audit Log →
                  </Link>
                </div>
              </section>
            ) : null}
          </div>
        )}
      </main>

      <Toast
        open={toast.open}
        message={toast.message}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </div>
  );
}
