"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Award, CheckCircle2, LogOut, PhoneCall, Printer } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AuthSession, AuthUser, clearSession, getStoredSession, saveSession } from "@/lib/auth";
import PendingApprovalCard from "@/components/PendingApprovalCard";
import ShelterFields from "@/components/ShelterFields";

export default function AccountPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"reporter" | "volunteer" | "shelter">("reporter");
  const [inviteCode, setInviteCode] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [shelterZone, setShelterZone] = useState("NORTH_STATION");
  const [newZone, setNewZone] = useState("");
  const [addressHint, setAddressHint] = useState("");
  const [initialBeds, setInitialBeds] = useState(5);
  const [initialBlankets, setInitialBlankets] = useState(10);

  const [phoneDraft, setPhoneDraft] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const cur = getStoredSession();
    setSession(cur);
    if (cur?.user?.phone) setPhoneDraft(cur.user.phone);
    if (cur?.token) {
      apiFetch<{ user: AuthUser }>("/auth/me", { authToken: cur.token })
        .then((res) => {
          const refreshed = { token: cur.token, user: res.user };
          saveSession(refreshed);
          setSession(refreshed);
          setPhoneDraft(res.user.phone || "");
        })
        .catch(() => {});
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setLoading(true);
    try {
      const endpoint = mode === "signup" ? "/auth/signup" : "/auth/login";
      const body =
        mode === "signup"
          ? {
              username,
              displayName,
              password,
              role,
              phone,
              inviteCode,
              affiliation,
              ...(role === "shelter"
                ? {
                    shelterName: displayName,
                    zone: shelterZone === "__NEW__" ? "" : shelterZone,
                    newZone: shelterZone === "__NEW__" ? newZone : "",
                    addressHint,
                    initialBeds,
                    initialBlankets,
                  }
                : {}),
            }
          : { username, password };
      const res = await apiFetch<AuthSession>(endpoint, { method: "POST", body });
      saveSession(res);
      setSession(res);
      setPhoneDraft(res.user.phone || "");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  if (session) {
    const u = session.user;
    const unlocked = (u.milestones || []).filter((m) => m.unlocked);
    const highest = unlocked[unlocked.length - 1] || null;
    const nextTarget = (u.milestones || []).find((m) => !m.unlocked) || null;
    const progressPct = nextTarget
      ? Math.min(100, Math.round((u.closedCount / nextTarget.threshold) * 100))
      : 100;

    return (
      <div>
        <div className="card no-print">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <h1 style={{ margin: 0 }}>{u.displayName}</h1>
              <p className="muted" style={{ marginBottom: 0 }}>
                @{u.username} · Role: <strong style={{ textTransform: "capitalize" }}>{u.role}</strong>
              </p>
            </div>
            <div className="row">
              {u.role === "reporter" && (
                <>
                  <Link href="/intake" className="btn btn-sm">Report Case</Link>
                  <Link href="/track" className="btn btn-secondary btn-sm">My Cases</Link>
                </>
              )}
              {u.role === "volunteer" && (
                <Link href="/volunteer" className="btn btn-sm">Open Volunteer Queue</Link>
              )}
              {u.role === "shelter" && (
                <Link href="/shelter" className="btn btn-sm">Open Shelter Desk</Link>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  clearSession();
                  setSession(null);
                }}
              >
                <LogOut size={15} /> Logout
              </button>
            </div>
          </div>

          <form
            className="row"
            style={{ marginTop: "0.95rem", paddingTop: "0.85rem", borderTop: "1px solid var(--border)" }}
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingPhone(true);
              setPhoneMsg("");
              try {
                const res = await apiFetch<{ user: AuthUser }>("/auth/profile", {
                  method: "POST",
                  authToken: session.token,
                  body: { phone: phoneDraft },
                });
                const updated = { token: session.token, user: res.user };
                saveSession(updated);
                setSession(updated);
                setPhoneMsg("Contact number saved.");
              } catch (err) {
                setPhoneMsg(err instanceof Error ? err.message : "Could not save phone number.");
              } finally {
                setSavingPhone(false);
              }
            }}
          >
            <PhoneCall size={16} color="#0f766e" />
            <input
              type="tel"
              className="input"
              style={{ flex: "1 1 220px", maxWidth: 280 }}
              placeholder="Contact phone (e.g. +91 98765 43210)"
              value={phoneDraft}
              onChange={(e) => setPhoneDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-secondary btn-sm" disabled={savingPhone}>
              {savingPhone ? "Saving..." : "Save Contact Number"}
            </button>
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              {phoneMsg || "Shown to verified volunteers when you report a case."}
            </span>
          </form>
        </div>

        {/* Pending / Declined onboarding status banner */}
        {u.accountStatus && u.accountStatus !== "APPROVED" && (
          <PendingApprovalCard
            session={session}
            onUpdated={(next) => setSession(next)}
          />
        )}

        {/* Verified Impact & Milestones */}
        <div className="card no-print">
          <h2 style={{ marginTop: 0 }}>Verified Impact & Milestones</h2>
          <p className="muted">
            Only verified <strong>CLOSED</strong> relief deliveries and shelter arrivals count toward
            milestones (cancelled or fake reports never earn credit).
          </p>

          <div className="stats-grid" style={{ marginBottom: "1rem" }}>
            <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
              <span className="stat-label">Verified Closed Cases</span>
              <span className="stat-value">{u.closedCount}</span>
              <span className="stat-sub">Confirmed deliveries / arrivals / gifts</span>
            </div>
            <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
              <span className="stat-label">Verified Donations</span>
              <span className="stat-value">{u.donatedCount ?? 0}</span>
              <span className="stat-sub">Confirmed by destination shelter</span>
            </div>
            <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
              <span className="stat-label">Current Recognition</span>
              <span className="stat-value" style={{ fontSize: "1.25rem" }}>
                {highest ? `${highest.title}` : "Getting Started"}
              </span>
              <span className="stat-sub">
                {nextTarget
                  ? `${nextTarget.threshold - u.closedCount} more for ${nextTarget.title} (${progressPct}%)`
                  : "All milestones unlocked!"}
              </span>
            </div>
          </div>

          <div className="grid-2">
            {(u.milestones || []).map((m) => (
              <div
                key={m.id}
                className="card"
                style={{
                  background: m.unlocked ? "#f0fdf4" : "var(--surface-alt)",
                  borderColor: m.unlocked ? "#86efac" : undefined,
                  marginBottom: 0,
                }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="row">
                    <Award size={18} color={m.unlocked ? "#15803d" : "#64748b"} />
                    <strong>{m.title}</strong>
                  </div>
                  <span className={`badge ${m.unlocked ? "badge-CLOSED" : "badge-CANCELLED"}`}>
                    {m.unlocked ? "UNLOCKED" : `${m.threshold} Closed`}
                  </span>
                </div>
                <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                  {m.tier} tier · Complete {m.threshold} verified relief case{m.threshold > 1 ? "s" : ""}
                </p>
              </div>
            ))}
          </div>

          {(u.donationMilestones?.length || 0) > 0 && (
            <div style={{ marginTop: "1.1rem" }}>
              <h3 style={{ margin: "0 0 0.5rem" }}>Donor Recognition Badges</h3>
              <div className="grid-2">
                {(u.donationMilestones || []).map((dm) => (
                  <div
                    key={dm.id}
                    className="card"
                    style={{
                      background: dm.unlocked ? "#f0fdf4" : "var(--surface-alt)",
                      borderColor: dm.unlocked ? "#86efac" : undefined,
                      marginBottom: 0,
                    }}
                  >
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <div className="row">
                        <Award size={18} color={dm.unlocked ? "#15803d" : "#64748b"} />
                        <strong>{dm.title}</strong>
                      </div>
                      <span className={`badge ${dm.unlocked ? "badge-CLOSED" : "badge-CANCELLED"}`}>
                        {dm.unlocked ? "UNLOCKED" : `${dm.threshold} Gifts`}
                      </span>
                    </div>
                    <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                      {dm.tier} tier · Deliver {dm.threshold} verified winter donation
                      {dm.threshold > 1 ? "s" : ""}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Printable Certificate */}
        <div className="card">
          <div className="row no-print" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
            <div>
              <h2 style={{ margin: 0 }}>Certificate of Winter Relief Impact</h2>
              <p className="muted" style={{ margin: 0 }}>
                {u.closedCount >= 1
                  ? "Unlocked! Print or save as PDF for recognition."
                  : "Complete at least 1 verified closed case to unlock your official certificate."}
              </p>
            </div>
            <button
              type="button"
              disabled={u.closedCount < 1}
              className="btn"
              onClick={() => window.print()}
            >
              <Printer size={16} /> Print / Save PDF Certificate
            </button>
          </div>

          <div className={`certificate${u.closedCount < 1 ? " certificate-locked" : ""}`}>
            <div className="certificate-inner">
              <div className="certificate-eyebrow">RaenBasera · Community Winter Relief</div>
              <h2 className="certificate-title">Certificate of Recognition</h2>
              <p className="muted" style={{ margin: "0.25rem 0 1rem" }}>
                This recognizes the verified winter outreach contribution of
              </p>
              <div className="certificate-name">{u.displayName}</div>
              <p style={{ margin: "0.75rem auto", maxWidth: 540 }}>
                Serving as a <strong>{u.role.toUpperCase()}</strong>, completing{" "}
                <strong>{u.closedCount}</strong> verified winter relief{" "}
                {u.closedCount === 1 ? "contribution" : "contributions"}
                {(u.donatedCount ?? 0) > 0 ? (
                  <>
                    {" "}
                    (including <strong>{u.donatedCount}</strong> verified{" "}
                    {u.donatedCount === 1 ? "donation" : "donations"})
                  </>
                ) : null}
                {highest ? (
                  <>
                    {" "}
                    and earning the <strong>{highest.title} ({highest.tier})</strong> milestone.
                  </>
                ) : (
                  "."
                )}
              </p>
              <div className="row" style={{ justifyContent: "center", marginTop: "1.25rem" }}>
                <span className="zone-chip">
                  <CheckCircle2 size={15} color="#0f766e" /> Verified via RaenBasera Dispatch Ledger
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="card" style={{ maxWidth: 480, margin: "1.5rem auto" }}>
      <h1 style={{ marginTop: 0 }}>{mode === "login" ? "Sign In to RaenBasera" : "Create Account"}</h1>
      <p className="muted">
        Reporters can report without logging in—signing in is optional for cross-device tracking and
        milestone certificates. Volunteers & shelter staff sign up using their team onboarding code.
      </p>

      <div className="row" style={{ marginBottom: "1rem" }}>
        <button
          type="button"
          className={`btn btn-sm ${mode === "login" ? "" : "btn-secondary"}`}
          onClick={() => {
            setMode("login");
            setErrorMsg("");
          }}
        >
          Sign In
        </button>
        <button
          type="button"
          className={`btn btn-sm ${mode === "signup" ? "" : "btn-secondary"}`}
          onClick={() => {
            setMode("signup");
            setErrorMsg("");
          }}
        >
          Create Account
        </button>
      </div>

      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

      <form onSubmit={handleSubmit}>
        <div className="field">
          <label className="label">Username (3–24 letters/numbers/_/-)</label>
          <input
            className="input"
            placeholder="e.g. asha_vol"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </div>

        {mode === "signup" && (
          <>
            <div className="field">
              <label className="label">
                {role === "shelter" ? "Shelter Name" : "Full / Display Name"}
              </label>
              <input
                className="input"
                placeholder={role === "shelter" ? "e.g. College Square Night Shelter" : "e.g. Asha Verma"}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="label">Account Role</label>
              <select
                className="select"
                value={role}
                onChange={(e) => setRole(e.target.value as "reporter" | "volunteer" | "shelter")}
              >
                <option value="reporter">Reporter (Optional — track my cases & earn badges)</option>
                <option value="volunteer">Volunteer (Use invite code or request Coordinator approval)</option>
                <option value="shelter">Register a Shelter (Adds shelter & beds once approved)</option>
              </select>
            </div>

            {role === "shelter" && (
              <ShelterFields
                zone={shelterZone}
                setZone={setShelterZone}
                newZone={newZone}
                setNewZone={setNewZone}
                addressHint={addressHint}
                setAddressHint={setAddressHint}
                initialBeds={initialBeds}
                setInitialBeds={setInitialBeds}
                initialBlankets={initialBlankets}
                setInitialBlankets={setInitialBlankets}
              />
            )}

            <div className="field">
              <label className="label">
                Contact Phone Number {role === "reporter" ? "(Recommended — lets volunteers reach you)" : "(optional)"}
              </label>
              <input
                type="tel"
                className="input"
                placeholder="e.g. +91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            {(role === "volunteer" || role === "shelter") && (
              <>
                <div className="field">
                  <label className="label">
                    {role === "volunteer" ? "Volunteer Invite Code (optional)" : "Shelter Invite Code (optional)"}
                  </label>
                  <input
                    className="input"
                    placeholder="e.g. RB-VOL-XXXXXX — leave blank to request Coordinator approval"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">Organization / Shelter / Shift (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. NSS Night Unit or North Station Shelter Warden"
                    value={affiliation}
                    onChange={(e) => setAffiliation(e.target.value)}
                  />
                </div>
              </>
            )}
          </>
        )}

        <div className="field">
          <label className="label">Password (min 6 characters)</label>
          <input
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <button type="submit" disabled={loading} className="btn" style={{ width: "100%" }}>
          {loading ? "Please wait..." : mode === "login" ? "Sign In" : "Create Account"}
        </button>
      </form>
    </div>
  );
}
