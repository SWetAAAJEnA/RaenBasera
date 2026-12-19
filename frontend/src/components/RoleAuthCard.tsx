"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { AuthSession, saveSession } from "@/lib/auth";
import ShelterFields from "@/components/ShelterFields";

export default function RoleAuthCard({
  role,
  title,
  onAccountSuccess,
  onPasscodeSuccess,
}: {
  role: "volunteer" | "shelter";
  title: string;
  onAccountSuccess: (session: AuthSession) => void;
  onPasscodeSuccess: (passcode: string) => void;
}) {
  const [tab, setTab] = useState<"login" | "signup" | "passcode">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [shelterZone, setShelterZone] = useState("NORTH_STATION");
  const [newZone, setNewZone] = useState("");
  const [addressHint, setAddressHint] = useState("");
  const [initialBeds, setInitialBeds] = useState(5);
  const [initialBlankets, setInitialBlankets] = useState(10);
  const [passcode, setPasscode] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setLoading(true);
    try {
      if (tab === "passcode") {
        await apiFetch("/auth/verify", {
          method: "POST",
          body: { role, passcode },
        });
        sessionStorage.setItem(role === "volunteer" ? "rb_vol_passcode" : "rb_shelter_passcode", passcode);
        onPasscodeSuccess(passcode);
        return;
      }

      const endpoint = tab === "signup" ? "/auth/signup" : "/auth/login";
      const body =
        tab === "signup"
          ? {
              username,
              displayName,
              password,
              role,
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
      if (res.user.role !== role) {
        setErrorMsg(`This account is registered as "${res.user.role}", not "${role}".`);
        return;
      }
      saveSession(res);
      onAccountSuccess(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 480, margin: "1.5rem auto" }}>
      <h1 style={{ marginTop: 0 }}>{title}</h1>
      <p className="muted">
        Sign in with your personal {role} account to track verified milestones and certificates, or
        use your team passcode.
      </p>

      <div className="row" style={{ marginBottom: "1rem" }}>
        <button
          type="button"
          className={`btn btn-sm ${tab === "login" ? "" : "btn-secondary"}`}
          onClick={() => {
            setTab("login");
            setErrorMsg("");
          }}
        >
          Account Sign In
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tab === "signup" ? "" : "btn-secondary"}`}
          onClick={() => {
            setTab("signup");
            setErrorMsg("");
          }}
        >
          Create {role === "volunteer" ? "Volunteer" : "Shelter"} Account
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tab === "passcode" ? "" : "btn-secondary"}`}
          onClick={() => {
            setTab("passcode");
            setErrorMsg("");
          }}
        >
          Team Passcode
        </button>
      </div>

      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

      <form onSubmit={handleSubmit}>
        {tab === "passcode" ? (
          <div className="field">
            <label className="label">
              {role === "volunteer" ? "Volunteer Passcode" : "Shelter Passcode"}
            </label>
            <input
              type="password"
              className="input"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label className="label">Username</label>
              <input
                className="input"
                placeholder={role === "volunteer" ? "e.g. asha_vol" : "e.g. north_shelter"}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            {tab === "signup" && (
              <>
                <div className="field">
                  <label className="label">
                    {role === "shelter" ? "Shelter Name" : "Display Name"}
                  </label>
                  <input
                    className="input"
                    placeholder={
                      role === "volunteer"
                        ? "e.g. Asha Verma"
                        : "e.g. College Square Night Shelter"
                    }
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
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
                    {role === "volunteer" ? "Invite / Onboarding Code (optional)" : "Shelter Invite Code (optional)"}
                  </label>
                  <input
                    className="input"
                    placeholder="e.g. RB-VOL-XXXXXX — leave blank to request approval"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                  />
                </div>
                {role === "volunteer" && (
                  <div className="field">
                    <label className="label">Organization / Shift (optional)</label>
                    <input
                      className="input"
                      placeholder="e.g. NSS Campus Unit / Independent Night Volunteer"
                      value={affiliation}
                      onChange={(e) => setAffiliation(e.target.value)}
                    />
                  </div>
                )}
              </>
            )}

            <div className="field">
              <label className="label">Password</label>
              <input
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </>
        )}

        <button type="submit" disabled={loading} className="btn" style={{ width: "100%" }}>
          {loading
            ? "Signing in..."
            : tab === "passcode"
            ? "Unlock with Passcode"
            : tab === "signup"
            ? "Create Account & Continue"
            : "Sign In & Continue"}
        </button>
      </form>
    </div>
  );
}
