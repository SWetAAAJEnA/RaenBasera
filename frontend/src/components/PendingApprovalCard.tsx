"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AuthSession, AuthUser, clearSession, saveSession } from "@/lib/auth";

export default function PendingApprovalCard({
  session,
  onUpdated,
}: {
  session: AuthSession;
  onUpdated: (next: AuthSession) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState("");
  const u = session.user;
  const rejected = u.accountStatus === "REJECTED";

  async function recheck() {
    setChecking(true);
    setErr("");
    try {
      const res = await apiFetch<{ user: AuthUser }>("/auth/me", { authToken: session.token });
      const updated: AuthSession = { token: session.token, user: res.user };
      saveSession(updated);
      onUpdated(updated);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not check approval status.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 520, margin: "1.5rem auto" }}>
      <div className="row" style={{ marginBottom: "0.75rem" }}>
        {rejected ? (
          <ShieldAlert size={22} color="#b91c1c" />
        ) : (
          <Clock size={22} color="#b45309" />
        )}
        <h1 style={{ margin: 0, fontSize: "1.35rem" }}>
          {rejected ? "Application Declined" : "Pending Coordinator Approval"}
        </h1>
      </div>

      <p className="muted">
        Signed in as <strong>{u.displayName}</strong> (@{u.username}, {u.role}).{" "}
        {rejected
          ? "Your onboarding request was declined by the City Coordinator."
          : "Your account was created without an invite code and is waiting for a City Coordinator to approve your access."}
      </p>

      {u.affiliation && (
        <p className="muted" style={{ fontSize: "0.9rem" }}>
          <strong>Affiliation submitted:</strong> {u.affiliation}
        </p>
      )}
      {u.decisionNote && (
        <div className="alert alert-warn" style={{ marginBottom: "0.9rem" }}>
          Coordinator note: {u.decisionNote}
        </div>
      )}
      {err && <div className="alert alert-danger">{err}</div>}

      <div className="row">
        <button type="button" className="btn btn-sm" onClick={recheck} disabled={checking}>
          <RefreshCw size={15} /> {checking ? "Checking..." : "Refresh Status"}
        </button>
        <Link href="/account" className="btn btn-secondary btn-sm">
          My Account
        </Link>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => clearSession()}
        >
          <LogOut size={15} /> Logout
        </button>
      </div>
    </div>
  );
}
