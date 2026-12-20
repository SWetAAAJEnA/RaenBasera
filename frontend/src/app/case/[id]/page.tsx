"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { MapPin, RefreshCw, Share2 } from "lucide-react";
import { apiFetch, CaseItem, cleanResourceName, formatTimeAgo, mapsSearchUrl, whatsappShareUrl, zoneLabel } from "@/lib/api";

function PrivateCaseContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const caseId = params.id;
  const token = searchParams.get("token") || "";

  const [item, setItem] = useState<CaseItem | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadCase() {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await apiFetch<{ case: CaseItem }>(
        `/cases/${encodeURIComponent(caseId)}?token=${encodeURIComponent(token)}`,
        { reporterToken: token }
      );
      setItem(res.case);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load private case.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (caseId && token) loadCase();
    else setLoading(false);
  }, [caseId, token]);

  async function confirmDelivery() {
    if (!item) return;
    setInfoMsg("");
    setErrorMsg("");
    try {
      const res = await apiFetch<{ case: CaseItem }>(`/cases/${item.caseId}/close-blanket`, {
        method: "POST",
        reporterToken: token,
        body: { mode: "reporter_confirmed", version: item.version },
      });
      setItem(res.case);
      setInfoMsg("Delivery confirmed by reporter. Case closed.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to confirm delivery.");
    }
  }

  async function resetCode() {
    if (!item) return;
    setInfoMsg("");
    setErrorMsg("");
    try {
      const res = await apiFetch<{ case: CaseItem }>(`/cases/${item.caseId}/reset-code`, {
        method: "POST",
        reporterToken: token,
        body: { version: item.version },
      });
      setItem(res.case);
      setInfoMsg("Generated a new delivery code and unlocked entry.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reset delivery code.");
    }
  }

  if (!token) {
    return (
      <div className="card">
        <div className="alert alert-danger">Missing private case token in URL.</div>
      </div>
    );
  }

  return (
    <div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h1 style={{ margin: 0 }}>Private Case Status: {caseId}</h1>
          <button onClick={loadCase} disabled={loading} className="btn btn-secondary">
            <RefreshCw size={16} /> Refresh
          </button>
        </div>

        {errorMsg && <div className="alert alert-danger" style={{ marginTop: "1rem" }}>{errorMsg}</div>}
        {infoMsg && <div className="alert alert-success" style={{ marginTop: "1rem" }}>{infoMsg}</div>}

        {item && (
          <div style={{ marginTop: "1rem" }}>
            <div className="row" style={{ marginBottom: "0.75rem" }}>
              <span className="badge badge-OPEN">{item.type}</span>
              <span className={`badge badge-${item.status}`}>{item.status}</span>
              {item.followUpFlag && <span className="badge badge-followup">FOLLOW-UP</span>}
              {item.moreThanFive && (
                <span className="badge badge-overdue">
                  5+ {item.type === "JACKET" ? "JACKETS" : "BLANKETS"} NEEDED
                </span>
              )}
            </div>

            {item.status !== "REFERRED" && item.status !== "CANCELLED" && (
              <div className="stepper" aria-label="Case progress">
                {(() => {
                  const order =
                    item.type === "TRANSFER"
                      ? ["AWAITING_SHELTER", "OPEN", "CLAIMED", "IN_TRANSIT", "CLOSED"]
                      : ["OPEN", "CLAIMED", "IN_TRANSIT", "CLOSED"];
                  const labels: Record<string, string> = {
                    AWAITING_SHELTER: "1. Shelter Hold",
                    OPEN: item.type === "TRANSFER" ? "2. Ready (Open)" : "1. Stock Held",
                    CLAIMED: item.type === "TRANSFER" ? "3. Claimed" : "2. Claimed",
                    IN_TRANSIT: item.type === "TRANSFER" ? "4. In Transit" : "3. In Transit",
                    CLOSED: item.type === "TRANSFER" ? "5. Arrived" : "4. Delivered",
                  };
                  const idx = order.indexOf(item.status);
                  return order.map((st, i) => {
                    const cls =
                      idx > i || item.status === "CLOSED"
                        ? "step-pill step-pill-done"
                        : idx === i
                        ? "step-pill step-pill-current"
                        : "step-pill";
                    return (
                      <div key={st} className={cls}>
                        {labels[st]}
                      </div>
                    );
                  });
                })()}
              </div>
            )}

            <p>
              <strong>Zone:</strong> {zoneLabel(item.zone)} · <strong>Landmark:</strong> {item.landmark}
            </p>
            <p>
              <strong>Assigned Shelter / Hub:</strong> {cleanResourceName(item.resourceName) || "Pending"} ·{" "}
              <strong>Volunteer:</strong> {item.volunteer || "Unassigned"}
            </p>
            <p className="muted">Last updated: {formatTimeAgo(item.updatedAt)}</p>

            <div className="row" style={{ marginBottom: "0.75rem" }}>
              <a
                href={mapsSearchUrl(`${item.landmark}, ${zoneLabel(item.zone)}`)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <MapPin size={14} /> Open Landmark in Maps
              </a>
              <a
                href={whatsappShareUrl(
                  `RaenBasera Case ${item.caseId} (${item.status}) · ${zoneLabel(item.zone)} — ${item.landmark}: ${typeof window !== "undefined" ? window.location.href : ""}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-success btn-sm"
              >
                <Share2 size={14} /> Share on WhatsApp
              </a>
            </div>

            {item.status === "REFERRED" && (
              <div className="alert alert-danger">
                <strong>Emergency Referral ({item.referralReason}):</strong> Please contact{" "}
                <strong>{item.referralTarget}</strong> immediately.
              </div>
            )}

            {(item.type === "BLANKET" || item.type === "JACKET") && item.status !== "CLOSED" && item.status !== "CANCELLED" && item.status !== "REFERRED" && (
              <div className="card" style={{ background: "var(--surface-alt)" }}>
                <p className="label">Your Private Delivery Code (Read to Volunteer at Handover)</p>
                <div className="code-box">{item.deliveryCode || "----"}</div>
                <p className="muted">
                  Wrong attempts: {item.codeAttempts}/3{" "}
                  {item.codeLocked ? "— CODE LOCKED after 3 wrong tries!" : ""}
                </p>

                <div className="row">
                  {item.status === "IN_TRANSIT" && (
                    <button onClick={confirmDelivery} className="btn btn-success">
                      Confirm Delivery (Reporter)
                    </button>
                  )}
                  <button onClick={resetCode} className="btn btn-warn">
                    Reset Delivery Code
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function PrivateCasePage() {
  return (
    <Suspense
      fallback={
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Loading private case tracker...
          </p>
        </div>
      }
    >
      <PrivateCaseContent />
    </Suspense>
  );
}
