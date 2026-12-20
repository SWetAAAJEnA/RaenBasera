"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, Gift, Search } from "lucide-react";
import { apiFetch, CaseItem, cleanResourceName, DonationItem, formatTimeAgo, readCachedApi, zoneLabel } from "@/lib/api";
import { AuthSession, getStoredSession, subscribeAuthChange } from "@/lib/auth";

interface SavedCaseLink {
  caseId: string;
  token: string;
  type: string;
  zone: string;
  landmark: string;
  createdAt: string;
}

export default function TrackCasePage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [myCases, setMyCases] = useState<CaseItem[]>([]);
  const [myDonations, setMyDonations] = useState<DonationItem[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [recentCases, setRecentCases] = useState<SavedCaseLink[]>([]);
  const [pastedLink, setPastedLink] = useState("");
  const [caseId, setCaseId] = useState("");
  const [token, setToken] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const sync = () => {
      const s = getStoredSession();
      setSession(s);
      if (s?.token) {
        const cCases = readCachedApi<{ cases: CaseItem[] }>("/cases/mine", { authToken: s.token });
        const cDon = readCachedApi<{ donations: DonationItem[] }>("/donations/mine", { authToken: s.token });
        if (cCases?.cases) setMyCases(cCases.cases);
        if (cDon?.donations) setMyDonations(cDon.donations);
        if (!cCases && !cDon) setLoadingMine(true);

        Promise.all([
          apiFetch<{ cases: CaseItem[] }>("/cases/mine", { authToken: s.token })
            .then((res) => setMyCases(res.cases || []))
            .catch(() => setMyCases([])),
          apiFetch<{ donations: DonationItem[] }>("/donations/mine", { authToken: s.token })
            .then((res) => setMyDonations(res.donations || []))
            .catch(() => setMyDonations([])),
        ]).finally(() => setLoadingMine(false));
      } else {
        setMyCases([]);
        setLoadingMine(false);
        try {
          const savedDon = JSON.parse(localStorage.getItem("rb_recent_donations") || "[]") as {
            donationId: string;
          }[];
          const ids = new Set(savedDon.map((x) => x.donationId));
          if (ids.size > 0) {
            const cAllDon = readCachedApi<{ donations: DonationItem[] }>("/donations");
            if (cAllDon?.donations) {
              setMyDonations(cAllDon.donations.filter((d) => ids.has(d.donationId)));
            } else {
              setLoadingMine(true);
            }
            apiFetch<{ donations: DonationItem[] }>("/donations")
              .then((res) => setMyDonations((res.donations || []).filter((d) => ids.has(d.donationId))))
              .catch(() => setMyDonations([]))
              .finally(() => setLoadingMine(false));
          } else {
            setMyDonations([]);
          }
        } catch {
          setMyDonations([]);
        }
      }
    };
    sync();
    try {
      const raw = localStorage.getItem("rb_recent_cases");
      if (raw) {
        setRecentCases(JSON.parse(raw));
      }
    } catch {
      // Ignore invalid localStorage
    }
    return subscribeAuthChange(sync);
  }, []);

  function openFromPastedLink(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    const val = pastedLink.trim();
    if (!val) return;
    try {
      const url = new URL(
        val.startsWith("http") ? val : `http://localhost${val.startsWith("/") ? "" : "/"}${val}`
      );
      const parts = url.pathname.split("/").filter(Boolean);
      const idx = parts.indexOf("case");
      const id = idx >= 0 && parts[idx + 1] ? parts[idx + 1] : "";
      const tok = url.searchParams.get("token") || "";
      if (!id || !tok) {
        setErrorMsg("Link must look like /case/RB-XXXXXX?token=...");
        return;
      }
      router.push(`/case/${encodeURIComponent(id)}?token=${encodeURIComponent(tok)}`);
    } catch {
      setErrorMsg("Could not parse that private case link.");
    }
  }

  function openFromIdAndToken(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    if (!caseId.trim() || !token.trim()) {
      setErrorMsg("Enter both Case ID and Private Token.");
      return;
    }
    router.push(`/case/${encodeURIComponent(caseId.trim())}?token=${encodeURIComponent(token.trim())}`);
  }

  return (
    <div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h1 style={{ marginTop: 0 }}>Track Your Reported Case</h1>
            <p className="muted" style={{ marginBottom: 0 }}>
              Open your private case link to see live status (WAITING, OPEN, CLAIMED,
              IN_TRANSIT, CLOSED) and your 4-digit blanket delivery code.
            </p>
          </div>
          {session ? (
            <Link href="/account" className="btn btn-secondary btn-sm">
              <Award size={15} /> View Milestones & Certificate
            </Link>
          ) : (
            <Link href="/account" className="btn btn-secondary btn-sm">
              Sign In to Sync Across Devices
            </Link>
          )}
        </div>
      </div>

      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

      {session && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Your Account Cases ({session.user.displayName})</h2>
          {loadingMine && myCases.length === 0 ? (
            <p className="muted" style={{ marginBottom: 0 }}>Loading your reported cases...</p>
          ) : myCases.length === 0 ? (
            <p className="muted" style={{ marginBottom: 0 }}>
              No cases linked to @{session.user.username} yet. Submit a report from{" "}
              <Link href="/intake">Report a Case</Link> while signed in to track them across any device.
            </p>
          ) : (
            myCases.map((c) => (
              <div
                key={c.caseId}
                className="card"
                style={{ background: "var(--surface-alt)", marginBottom: "0.6rem" }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="row">
                    <strong>{c.caseId}</strong>
                    <span className="badge badge-OPEN">{c.type}</span>
                    <span className={`badge badge-${c.status}`}>{c.status}</span>
                    {c.deliveryCode && c.status !== "REFERRED" && (
                      <span className="zone-chip" style={{ fontWeight: 700 }}>
                        Code: {c.deliveryCode}
                      </span>
                    )}
                  </div>
                  <Link
                    href={`/case/${encodeURIComponent(c.caseId)}?token=${encodeURIComponent(
                      c.reporterToken || ""
                    )}`}
                    className="btn btn-sm"
                  >
                    Open Live Tracker
                  </Link>
                </div>
                <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                  {zoneLabel(c.zone)} · {c.landmark} · {formatTimeAgo(c.updatedAt)}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {recentCases.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Recently Reported From This Browser</h2>
          {recentCases.map((rc) => (
            <div
              key={rc.caseId}
              className="card"
              style={{ background: "var(--surface-alt)", marginBottom: "0.6rem" }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div>
                  <strong>{rc.caseId}</strong> ·{" "}
                  <span className="muted">
                    {rc.type} · {rc.landmark}
                  </span>
                </div>
                <Link
                  href={`/case/${encodeURIComponent(rc.caseId)}?token=${encodeURIComponent(rc.token)}`}
                  className="btn btn-sm"
                >
                  Open Status & Code
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.5rem" }}>
          <h2 style={{ margin: 0 }}>
            <Gift size={19} style={{ verticalAlign: "text-bottom", marginRight: 7 }} />
            Your Winter Donations
          </h2>
          <Link href="/donate" className="btn btn-secondary btn-sm">
            Donate Essentials
          </Link>
        </div>
        {loadingMine && myDonations.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>Loading your donations...</p>
        ) : myDonations.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            No donations tracked here yet. Pledge beds, blankets, jackets, or heaters on{" "}
            <Link href="/donate">Donate</Link> to see live pickup &amp; shelter receipt updates.
          </p>
        ) : (
          myDonations.map((d) => (
            <div
              key={d.donationId}
              className="card"
              style={{ background: "var(--surface-alt)", marginBottom: "0.6rem" }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{d.donationId}</strong>
                  <span className="badge badge-blanket">{d.category}</span>
                  <span className={`badge badge-${d.status}`}>{d.status}</span>
                </div>
                <span className="muted" style={{ fontSize: "0.82rem" }}>
                  {formatTimeAgo(d.updatedAt || d.createdAt)}
                </span>
              </div>
              <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                {d.quantity}× {d.category}
                {d.itemDescription ? ` (${d.itemDescription})` : ""} →{" "}
                <strong>{cleanResourceName(d.targetShelterName)}</strong> ·{" "}
                {d.deliveryMode === "SELF_DROP"
                  ? "Self-Drop"
                  : `Volunteer Pickup${d.volunteer ? ` (${d.volunteer})` : ""}`}
              </p>
              {d.stockApplied && (
                <p style={{ margin: "0.25rem 0 0", fontSize: "0.84rem", color: "#0f766e" }}>
                  Confirmed &amp; added +{d.stockApplied.added} to{" "}
                  {cleanResourceName(d.stockApplied.resourceName)}.
                </p>
              )}
            </div>
          ))
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Paste Private Case Link</h2>
          <form onSubmit={openFromPastedLink}>
            <div className="field">
              <label className="label">Private Case URL</label>
              <input
                className="input"
                placeholder="/case/RB-25E2FD?token=..."
                value={pastedLink}
                onChange={(e) => setPastedLink(e.target.value)}
              />
            </div>
            <button type="submit" className="btn">
              <Search size={16} /> Open Case Status
            </button>
          </form>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Or Enter Case ID + Token</h2>
          <form onSubmit={openFromIdAndToken}>
            <div className="field">
              <label className="label">Case ID</label>
              <input
                className="input"
                placeholder="e.g. RB-25E2FD"
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label">Private Reporter Token</label>
              <input
                className="input"
                placeholder="Paste token from intake confirmation"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-secondary">
              Check Status
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
