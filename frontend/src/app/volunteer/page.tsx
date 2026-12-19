"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  Gift,
  LogOut,
  MapPin,
  PhoneCall,
  ShieldAlert,
  Truck,
} from "lucide-react";
import {
  apiFetch,
  CaseItem,
  cleanResourceName,
  DonationItem,
  formatTimeAgo,
  mapsSearchUrl,
  PRESET_ZONES,
  readCachedApi,
  ResourceItem,
  ZoneItem,
  zoneLabel,
} from "@/lib/api";
import {
  AuthSession,
  clearSession,
  getStoredSession,
  subscribeAuthChange,
} from "@/lib/auth";
import RoleAuthCard from "@/components/RoleAuthCard";
import PendingApprovalCard from "@/components/PendingApprovalCard";
import Toast, { ToastMessage } from "@/components/Toast";

export default function VolunteerPage() {
  const [passcode, setPasscode] = useState("");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authed, setAuthed] = useState(false);
  const [volunteerName, setVolunteerName] = useState("Volunteer-1");

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [shelters, setShelters] = useState<ResourceItem[]>([]);
  const [redirectTargets, setRedirectTargets] = useState<
    Record<string, string>
  >({});
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);
  const [zoneFilter, setZoneFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [bulkQtyInputs, setBulkQtyInputs] = useState<Record<string, string>>(
    {},
  );
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [personLeft, setPersonLeft] = useState(false);
  const [msg, setMsg] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const syncAuth = () => {
      const s = getStoredSession();
      const savedPass = sessionStorage.getItem("rb_vol_passcode");
      const savedName = sessionStorage.getItem("rb_vol_name");
      if (s && s.user.role === "volunteer") {
        setSession(s);
        setVolunteerName(s.user.displayName);
        setAuthed((s.user.accountStatus || "APPROVED") === "APPROVED");
      } else if (savedPass) {
        setSession(null);
        setPasscode(savedPass);
        setAuthed(true);
        if (savedName) setVolunteerName(savedName);
      } else {
        setSession(null);
        setPasscode("");
        setAuthed(false);
        if (savedName) setVolunteerName(savedName);
      }
    };
    syncAuth();
    return subscribeAuthChange(syncAuth);
  }, []);

  async function loadCases(silent = false) {
    const cCases = readCachedApi<{ cases: CaseItem[] }>("/cases", {
      passcode,
      authToken: session?.token,
    });
    const cDon = readCachedApi<{ donations: DonationItem[] }>("/donations", {
      passcode,
      authToken: session?.token,
    });
    if (cCases?.cases) setCases(cCases.cases);
    if (cDon?.donations) setDonations(cDon.donations);

    try {
      const [caseData, donData] = await Promise.all([
        apiFetch<{ cases: CaseItem[] }>("/cases", {
          passcode,
          authToken: session?.token,
        }),
        apiFetch<{ donations: DonationItem[] }>("/donations", {
          passcode,
          authToken: session?.token,
        }),
      ]);
      setCases(caseData.cases || []);
      setDonations(donData.donations || []);
    } catch (err) {
      if (!silent) {
        setMsg({
          kind: "danger",
          text: err instanceof Error ? err.message : "Failed to load queue.",
        });
      }
    }
  }

  async function runDonationAction(
    donationId: string,
    action: string,
    extraBody: Record<string, unknown> = {},
  ) {
    setMsg(null);
    const target = donations.find((d) => d.donationId === donationId);
    try {
      const res = await apiFetch<{ donation: DonationItem }>(
        `/donations/${donationId}/${action}`,
        {
          method: "POST",
          passcode,
          authToken: session?.token,
          body: {
            version: target?.version,
            volunteerName: volunteerName.trim() || "Volunteer",
            ...extraBody,
          },
        },
      );
      setMsg({
        kind: "success",
        text: `${donationId} → ${res.donation.status} (${cleanResourceName(res.donation.targetShelterName)})`,
      });
      await loadCases(true);
    } catch (err) {
      setMsg({
        kind: "danger",
        text: err instanceof Error ? err.message : "Donation action failed.",
      });
      await loadCases(true);
    }
  }

  async function dispatchBulkFollowup(c: CaseItem) {
    setMsg(null);
    const defaultRem = Math.max(1, (c.estimatedTotal || 20) - c.quantity);
    const remQty = Number(bulkQtyInputs[c.caseId] ?? defaultRem);
    try {
      const res = await apiFetch<{ case: CaseItem; followupCase: CaseItem }>(
        `/cases/${c.caseId}/bulk-followup`,
        {
          method: "POST",
          passcode,
          authToken: session?.token,
          body: { version: c.version, remainingQty: remQty },
        },
      );
      setMsg({
        kind: "success",
        text: `On-site verified! Created follow-up batch ${res.followupCase.caseId} for ${res.followupCase.quantity} remaining blankets (${res.followupCase.status}).`,
      });
      await loadCases();
    } catch (err) {
      setMsg({
        kind: "danger",
        text:
          err instanceof Error
            ? err.message
            : "Failed to create bulk follow-up.",
      });
      await loadCases();
    }
  }

  useEffect(() => {
    if (!authed) return;
    loadCases(false);
    apiFetch<{ resources?: ResourceItem[]; zones?: ZoneItem[] }>("/resources")
      .then((d) => {
        if (d.zones?.length) setZones(d.zones);
        if (d.resources?.length) {
          setShelters(d.resources.filter((r) => r.resourceType === "SHELTER"));
        }
      })
      .catch(() => {});
    const timer = setInterval(() => {
      loadCases(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [authed, passcode, session?.token]);

  async function runAction(
    caseId: string,
    action: string,
    extraBody: Record<string, unknown> = {},
  ) {
    setMsg(null);
    const target = cases.find((c) => c.caseId === caseId);
    try {
      const res = await apiFetch<{ case: CaseItem }>(
        `/cases/${caseId}/${action}`,
        {
          method: "POST",
          passcode,
          authToken: session?.token,
          body: {
            version: target?.version,
            volunteer: volunteerName.trim() || "Volunteer",
            ...extraBody,
          },
        },
      );
      const stillWaiting = action === "retry" && res.case.status === "WAITING";
      setMsg({
        kind: stillWaiting ? "warn" : "success",
        text: stillWaiting
          ? `${caseId} still WAITING — no free beds or blanket stock available in this zone yet.`
          : `${caseId} → ${res.case.status}${res.case.resourceName ? ` (${cleanResourceName(res.case.resourceName)})` : ""}${res.case.volunteer ? ` · ${res.case.volunteer}` : ""}`,
      });
      await loadCases();
    } catch (err) {
      setMsg({
        kind: "danger",
        text: err instanceof Error ? err.message : "Action failed.",
      });
      await loadCases();
    }
  }

  async function submitCancel() {
    if (!cancelTarget) return;
    await runAction(cancelTarget, "cancel", {
      reason: cancelReason,
      personLeft,
    });
    setCancelTarget(null);
    setCancelReason("");
    setPersonLeft(false);
  }

  if (!authed) {
    if (
      session &&
      session.user.role === "volunteer" &&
      (session.user.accountStatus || "APPROVED") !== "APPROVED"
    ) {
      return (
        <PendingApprovalCard
          session={session}
          onUpdated={(next) => {
            setSession(next);
            setVolunteerName(next.user.displayName);
            setAuthed((next.user.accountStatus || "APPROVED") === "APPROVED");
          }}
        />
      );
    }
    return (
      <RoleAuthCard
        role="volunteer"
        title="Volunteer Dispatch Login"
        onAccountSuccess={(s) => {
          setSession(s);
          setVolunteerName(s.user.displayName);
          setAuthed((s.user.accountStatus || "APPROVED") === "APPROVED");
        }}
        onPasscodeSuccess={(p) => {
          setPasscode(p);
          setAuthed(true);
        }}
      />
    );
  }

  const activeSet = new Set([
    "WAITING",
    "AWAITING_SHELTER",
    "OPEN",
    "CLAIMED",
    "IN_TRANSIT",
  ]);
  const filtered = cases.filter((c) => {
    if (zoneFilter !== "ALL" && c.zone !== zoneFilter) return false;
    if (statusFilter === "ACTIVE" && !activeSet.has(c.status)) return false;
    if (
      statusFilter !== "ALL" &&
      statusFilter !== "ACTIVE" &&
      c.status !== statusFilter
    )
      return false;
    return true;
  });

  return (
    <div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0 }}>Volunteer Dispatch</h1>
            <p className="muted" style={{ marginBottom: 0 }}>
              Delivery codes are hidden here and shown only on the
              reporter&apos;s private case link.
            </p>
          </div>
          <div className="row">
            {session && (
              <Link href="/account" className="btn btn-secondary btn-sm">
                <Award size={15} /> {session.user.displayName} · Milestones
              </Link>
            )}
            <button
              onClick={() => {
                clearSession();
                setSession(null);
                setPasscode("");
                setAuthed(false);
              }}
              className="btn btn-secondary btn-sm"
            >
              <LogOut size={15} /> Logout
            </button>
          </div>
        </div>

        <div className="grid-3" style={{ marginTop: "1rem" }}>
          <div>
            <label className="label">Active Volunteer Name</label>
            <input
              className="input"
              value={volunteerName}
              onChange={(e) => {
                setVolunteerName(e.target.value);
                sessionStorage.setItem("rb_vol_name", e.target.value);
              }}
            />
          </div>
          <div>
            <label className="label">Zone Filter</label>
            <select
              className="select"
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
            >
              <option value="ALL">All Zones</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Status Filter</label>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ACTIVE">Active Cases</option>
              <option value="ALL">All Cases</option>
              <option value="OPEN">OPEN</option>
              <option value="CLAIMED">CLAIMED</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="WAITING">WAITING</option>
              <option value="CLOSED">CLOSED</option>
              <option value="REFERRED">REFERRED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>
      </div>

      <Toast message={msg} onClose={() => setMsg(null)} />

      {/* Donated Winter Bundles (Concurrent Claim Lock + Mid-Route Redirects) */}
      {(() => {
        const activeDonations = donations.filter(
          (d) =>
            d.status !== "CLOSED" &&
            d.status !== "CANCELLED" &&
            (zoneFilter === "ALL" || d.targetZone === zoneFilter) &&
            (d.deliveryMode === "VOLUNTEER_PICKUP" || d.needsChanged),
        );
        return (
          <div className="card">
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                marginBottom: "0.5rem",
              }}
            >
              <h2 style={{ margin: 0 }}>
                <Gift
                  size={19}
                  style={{ verticalAlign: "text-bottom", marginRight: 7 }}
                />
                Donated Bundles: Pickups &amp; Mid-Route Rerouting
              </h2>
              <span className="muted" style={{ fontSize: "0.83rem" }}></span>
            </div>
            {activeDonations.length === 0 ? (
              <p className="muted" style={{ marginBottom: 0 }}>
                No volunteer donation pickups waiting in this filter.
              </p>
            ) : (
              activeDonations.map((d) => {
                const fallbackAlt = d.alternateShelters?.[0]?.resourceId || "";
                const chosenRedirect =
                  redirectTargets[d.donationId] ?? fallbackAlt;
                return (
                  <div
                    key={d.donationId}
                    className="card"
                    style={{
                      background: "var(--surface-alt)",
                      borderColor: d.needsChanged ? "#d97706" : undefined,
                    }}
                  >
                    <div
                      className="row"
                      style={{ justifyContent: "space-between" }}
                    >
                      <div className="row">
                        <strong>{d.donationId}</strong>
                        <span className="badge badge-blanket">
                          {d.category}
                        </span>
                        <span className={`badge badge-${d.status}`}>
                          {d.status}
                        </span>
                        {d.needsChanged && (
                          <span className="badge badge-overdue">
                            SHELTER NEEDS CHANGED MID-ROUTE
                          </span>
                        )}
                      </div>
                      <span className="muted">
                        v{d.version} · {zoneLabel(d.targetZone, zones)} ·{" "}
                        {formatTimeAgo(d.updatedAt || d.createdAt)}
                      </span>
                    </div>

                    <p style={{ margin: "0.4rem 0" }}>
                      <strong>{d.quantity}×</strong> {d.category}
                      {d.itemDescription
                        ? ` (${d.itemDescription})`
                        : ""} →{" "}
                      <strong>{cleanResourceName(d.targetShelterName)}</strong>
                      {d.pickupAddress ? ` · Pickup: ${d.pickupAddress}` : ""}
                      {d.volunteer ? ` · Claimed by: ${d.volunteer}` : ""}
                    </p>

                    {d.donorPhone ? (
                      <div className="row" style={{ marginBottom: "0.45rem" }}>
                        <a
                          href={`tel:${d.donorPhone}`}
                          className="helpline-pill helpline-pill-primary"
                        >
                          <PhoneCall size={14} /> Call Donor (
                          {d.donorDisplayName || "Citizen"}): {d.donorPhone}
                        </a>
                        <a
                          href={mapsSearchUrl(
                            `${d.pickupAddress || cleanResourceName(d.targetShelterName)}, ${zoneLabel(d.targetZone, zones)}`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <MapPin size={14} /> Open in Maps
                        </a>
                      </div>
                    ) : (
                      <div className="row" style={{ marginBottom: "0.45rem" }}>
                        <a
                          href={mapsSearchUrl(
                            `${d.pickupAddress || cleanResourceName(d.targetShelterName)}, ${zoneLabel(d.targetZone, zones)}`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <MapPin size={14} /> Open in Maps
                        </a>
                      </div>
                    )}

                    {d.needsChanged && (
                      <div
                        className="alert alert-warn"
                        style={{ marginBottom: "0.55rem" }}
                      >
                        <AlertTriangle
                          size={15}
                          style={{
                            verticalAlign: "text-bottom",
                            marginRight: 6,
                          }}
                        />
                        <strong>Mid-Route Alert:</strong> {d.needsChangeMessage}{" "}
                        {d.alternateShelters && d.alternateShelters.length > 0
                          ? `Recommended shelter asking for ${d.category.toLowerCase()}: ${cleanResourceName(
                              d.alternateShelters[0].name,
                            )} (needs ${d.alternateShelters[0].need}).`
                          : "Choose another shelter below to redirect this bundle cleanly."}
                      </div>
                    )}

                    <div className="row" style={{ marginTop: "0.4rem" }}>
                      {d.deliveryMode === "VOLUNTEER_PICKUP" &&
                        d.status === "OPEN" && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() =>
                              runDonationAction(d.donationId, "claim")
                            }
                          >
                            <Truck size={14} /> Claim Pickup
                          </button>
                        )}
                      {d.deliveryMode === "VOLUNTEER_PICKUP" &&
                        d.status === "CLAIMED" && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() =>
                              runDonationAction(d.donationId, "pickup")
                            }
                          >
                            Mark Picked Up (IN_TRANSIT)
                          </button>
                        )}
                      {(d.needsChanged ||
                        d.status === "CLAIMED" ||
                        d.status === "IN_TRANSIT") &&
                        shelters.filter(
                          (s) => s.resourceId !== d.targetShelterId,
                        ).length > 0 && (
                          <div className="row">
                            <select
                              className="select"
                              style={{ maxWidth: 270 }}
                              value={chosenRedirect}
                              onChange={(e) =>
                                setRedirectTargets((p) => ({
                                  ...p,
                                  [d.donationId]: e.target.value,
                                }))
                              }
                            >
                              <option value="">Redirect to shelter...</option>
                              {(d.alternateShelters || []).map((alt) => (
                                <option
                                  key={alt.resourceId}
                                  value={alt.resourceId}
                                >
                                  ★ {cleanResourceName(alt.name)} (needs{" "}
                                  {alt.need})
                                </option>
                              ))}
                              {shelters
                                .filter(
                                  (s) =>
                                    s.resourceId !== d.targetShelterId &&
                                    !(d.alternateShelters || []).some(
                                      (a) => a.resourceId === s.resourceId,
                                    ),
                                )
                                .map((s) => (
                                  <option
                                    key={s.resourceId}
                                    value={s.resourceId}
                                  >
                                    {cleanResourceName(s.name)} (
                                    {zoneLabel(s.zone, zones)})
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              disabled={!chosenRedirect}
                              className="btn btn-warn btn-sm"
                              onClick={() =>
                                runDonationAction(d.donationId, "redirect", {
                                  toShelterId: chosenRedirect,
                                  reason: d.needsChanged
                                    ? "Target shelter needs dropped mid-route"
                                    : "Volunteer rerouted to shelter in need",
                                })
                              }
                            >
                              Redirect Mid-Route
                            </button>
                          </div>
                        )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        );
      })()}

      {cancelTarget && (
        <div className="card" style={{ borderColor: "#ef4444" }}>
          <h3 style={{ marginTop: 0 }}>Cancel Case {cancelTarget}</h3>
          <div className="field">
            <label className="label">Cancellation Reason *</label>
            <input
              className="input"
              placeholder="e.g. Person moved away before arrival"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <label
            className="row"
            style={{ cursor: "pointer", marginBottom: "0.85rem" }}
          >
            <input
              type="checkbox"
              checked={personLeft}
              onChange={(e) => setPersonLeft(e.target.checked)}
            />
            <span>Person has left (mark follow-up flag)</span>
          </label>
          <div className="row">
            <button
              onClick={submitCancel}
              disabled={!cancelReason.trim()}
              className="btn btn-danger"
            >
              Confirm Cancel & Release Hold
            </button>
            <button
              onClick={() => setCancelTarget(null)}
              className="btn btn-secondary"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No cases match this filter.
          </p>
        </div>
      ) : (
        filtered.map((c) => {
          const isActive = activeSet.has(c.status);
          return (
            <div key={c.caseId} className="card">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{c.caseId}</strong>
                  <span className="badge badge-OPEN">{c.type}</span>
                  <span className={`badge badge-${c.status}`}>{c.status}</span>
                  {c.followUpFlag && (
                    <span className="badge badge-followup">FOLLOW-UP</span>
                  )}
                  {c.moreThanFive && (
                    <span className="badge badge-overdue">
                      5+ {c.type === "JACKET" ? "JACKETS" : "BLANKETS"} NEEDED
                    </span>
                  )}
                  {c.verifiedBulk && (
                    <span className="badge badge-OPEN">VERIFIED BULK</span>
                  )}
                  {c.bulkFollowupCreated && (
                    <span className="badge badge-CLOSED">
                      REMAINING DISPATCHED
                    </span>
                  )}
                  {c.overdueShelter && (
                    <span className="badge badge-overdue">SHELTER 10m+</span>
                  )}
                  {c.overdueTransit && (
                    <span className="badge badge-overdue">TRANSIT 10m+</span>
                  )}
                </div>
                <span className="muted">
                  v{c.version} · {zoneLabel(c.zone, zones)} ·{" "}
                  {formatTimeAgo(c.updatedAt)}
                </span>
              </div>

              <p style={{ margin: "0.45rem 0" }}>
                <strong>Landmark:</strong> {c.landmark} · <strong>Qty:</strong>{" "}
                {c.quantity}
                {c.estimatedTotal ? ` (Est. total: ${c.estimatedTotal})` : ""}
                {c.parentCaseId ? ` · Follow-up for: ${c.parentCaseId}` : ""}
                {c.resourceName
                  ? ` · Hub/Shelter: ${cleanResourceName(c.resourceName)}`
                  : ""}
                {c.volunteer ? ` · Volunteer: ${c.volunteer}` : ""}
              </p>

              <div className="row" style={{ marginBottom: "0.5rem" }}>
                {c.reporterPhone && (
                  <a
                    href={`tel:${c.reporterPhone}`}
                    className="helpline-pill helpline-pill-primary"
                  >
                    <PhoneCall size={14} /> Call Reporter
                    {c.reporterDisplayName ? ` (${c.reporterDisplayName})` : ""}
                    : {c.reporterPhone}
                  </a>
                )}
                <a
                  href={mapsSearchUrl(
                    `${c.landmark}, ${zoneLabel(c.zone, zones)}`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <MapPin size={14} /> Open in Maps
                </a>
              </div>

              {c.status === "REFERRED" && (
                <div
                  className="alert alert-danger"
                  style={{ marginBottom: "0.5rem" }}
                >
                  Emergency referral ({c.referralReason}) →{" "}
                  <strong>{c.referralTarget}</strong>. Dispatch blocked.
                </div>
              )}

              {c.cancelReason && (
                <p className="muted">Cancelled reason: {c.cancelReason}</p>
              )}

              {isActive && (
                <div className="row" style={{ marginTop: "0.5rem" }}>
                  {c.status === "WAITING" && (
                    <>
                      <button
                        className="btn btn-sm"
                        onClick={() => runAction(c.caseId, "retry")}
                      >
                        Retry Availability
                      </button>
                      {c.type === "TRANSFER" && (
                        <button
                          className="btn btn-warn btn-sm"
                          onClick={() =>
                            runAction(c.caseId, "switch-to-blanket")
                          }
                        >
                          Switch to Blanket
                        </button>
                      )}
                    </>
                  )}

                  {c.status === "AWAITING_SHELTER" && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => runAction(c.caseId, "rematch")}
                    >
                      Re-match Shelter
                    </button>
                  )}

                  {c.status === "OPEN" && (
                    <button
                      className="btn btn-success btn-sm"
                      onClick={() => runAction(c.caseId, "claim")}
                    >
                      Claim Case
                    </button>
                  )}

                  {c.status === "CLAIMED" && (
                    <>
                      <button
                        className="btn btn-success btn-sm"
                        onClick={() => runAction(c.caseId, "pickup")}
                      >
                        Mark Picked Up (IN_TRANSIT)
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => runAction(c.caseId, "release")}
                      >
                        Release Claim
                      </button>
                    </>
                  )}

                  {c.status === "IN_TRANSIT" &&
                    (c.type === "BLANKET" || c.type === "JACKET") && (
                      <div className="row">
                        {c.codeLocked ? (
                          <span
                            className="alert alert-danger"
                            style={{ margin: 0, padding: "0.35rem 0.6rem" }}
                          >
                            Code locked (3 wrong tries) — reporter must confirm
                            or reset
                          </span>
                        ) : (
                          <>
                            <input
                              className="input"
                              style={{ width: 130 }}
                              placeholder="4-digit code"
                              value={codeInputs[c.caseId] || ""}
                              onChange={(e) =>
                                setCodeInputs((p) => ({
                                  ...p,
                                  [c.caseId]: e.target.value,
                                }))
                              }
                            />
                            <button
                              className="btn btn-success btn-sm"
                              onClick={() =>
                                runAction(c.caseId, "close-blanket", {
                                  mode: "code",
                                  code: codeInputs[c.caseId] || "",
                                })
                              }
                            >
                              Verify Code & Close
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                runAction(c.caseId, "close-blanket", {
                                  mode: "volunteer_confirmed",
                                })
                              }
                            >
                              Close as Volunteer-Confirmed
                            </button>
                          </>
                        )}
                      </div>
                    )}

                  {c.type === "TRANSFER" && c.status !== "WAITING" && (
                    <button
                      className="btn btn-warn btn-sm"
                      onClick={() =>
                        runAction(c.caseId, "person-declines-shelter")
                      }
                    >
                      Person Declines Shelter → Blanket
                    </button>
                  )}

                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => {
                      setCancelTarget(c.caseId);
                      setCancelReason("");
                      setPersonLeft(false);
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() =>
                      runAction(c.caseId, "refer-emergency", {
                        emergencyType: "MEDICAL",
                      })
                    }
                  >
                    <ShieldAlert size={14} /> Medical (112)
                  </button>
                  <button
                    className="btn btn-warn btn-sm"
                    onClick={() =>
                      runAction(c.caseId, "refer-emergency", {
                        emergencyType: "CHILD_ALONE",
                      })
                    }
                  >
                    Child Alone (1098)
                  </button>
                </div>
              )}

              {(c.type === "BLANKET" || c.type === "JACKET") &&
                c.moreThanFive &&
                !c.bulkFollowupCreated &&
                (c.status === "CLAIMED" ||
                  c.status === "IN_TRANSIT" ||
                  c.status === "CLOSED") && (
                  <div
                    className="row"
                    style={{
                      marginTop: "0.65rem",
                      padding: "0.6rem",
                      background: "var(--surface-alt)",
                      borderRadius: 8,
                    }}
                  >
                    <span className="muted">
                      On-site verified? Remaining{" "}
                      {c.type === "JACKET" ? "jackets" : "blankets"} needed:
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      className="input"
                      style={{ width: 85 }}
                      value={
                        bulkQtyInputs[c.caseId] ??
                        String(
                          Math.max(1, (c.estimatedTotal || 20) - c.quantity),
                        )
                      }
                      onChange={(e) =>
                        setBulkQtyInputs((p) => ({
                          ...p,
                          [c.caseId]: e.target.value,
                        }))
                      }
                    />
                    <button
                      className="btn btn-success btn-sm"
                      onClick={() => dispatchBulkFollowup(c)}
                    >
                      Verify On-Site & Dispatch Remaining
                    </button>
                  </div>
                )}
            </div>
          );
        })
      )}
    </div>
  );
}
