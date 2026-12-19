"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Award, LogOut, ShieldAlert, Check, X, ArrowRightLeft, Gift, PackageCheck } from "lucide-react";
import { apiFetch, CaseItem, cleanResourceName, DonationItem, formatTimeAgo, PRESET_ZONES, readCachedApi, ResourceItem, ResourceNeeds, ZoneItem, zoneLabel } from "@/lib/api";
import { AuthSession, AuthUser, clearSession, getStoredSession, saveSession, subscribeAuthChange } from "@/lib/auth";
import RoleAuthCard from "@/components/RoleAuthCard";
import PendingApprovalCard from "@/components/PendingApprovalCard";
import ResourceInventoryCard from "@/components/ResourceInventoryCard";
import Toast, { ToastMessage } from "@/components/Toast";

export default function ShelterPage() {
  const [passcode, setPasscode] = useState("");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authed, setAuthed] = useState(false);

  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [selectedShelterId, setSelectedShelterId] = useState<string>("");
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [needsDraft, setNeedsDraft] = useState<ResourceNeeds>({
    beds: 0,
    blankets: 0,
    jackets: 0,
    essentials: 0,
  });
  const [needsShelterIdLoaded, setNeedsShelterIdLoaded] = useState<string>("");
  const [msg, setMsg] = useState<ToastMessage | null>(null);
  const didInitSelectionRef = useRef(false);

  useEffect(() => {
    const syncAuth = () => {
      const s = getStoredSession();
      const savedPass = sessionStorage.getItem("rb_shelter_passcode");
      if (s && s.user.role === "shelter") {
        setSession(s);
        setAuthed((s.user.accountStatus || "APPROVED") === "APPROVED");
      } else if (savedPass) {
        setSession(null);
        setPasscode(savedPass);
        setAuthed(true);
      } else {
        setSession(null);
        setPasscode("");
        setAuthed(false);
      }
    };
    syncAuth();
    const cur = getStoredSession();
    if (cur?.token && cur.user.role === "shelter") {
      apiFetch<{ user: AuthUser }>("/auth/me", { authToken: cur.token })
        .then((res) => {
          const updated: AuthSession = { token: cur.token, user: res.user };
          saveSession(updated);
          setSession(updated);
        })
        .catch(() => {});
    }
    return subscribeAuthChange(syncAuth);
  }, []);

  async function loadData(resetDrafts = false) {
    const cRes = readCachedApi<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources");
    const cCases = readCachedApi<{ cases: CaseItem[] }>("/cases", { passcode, authToken: session?.token });
    const cDon = readCachedApi<{ donations: DonationItem[] }>("/donations", { passcode, authToken: session?.token });
    if (cRes?.resources?.length) {
      setResources(
        cRes.resources.slice().sort((a, b) => cleanResourceName(a.name).localeCompare(cleanResourceName(b.name)))
      );
      if (cRes.zones?.length) setZones(cRes.zones);
    }
    if (cCases?.cases) setCases(cCases.cases);
    if (cDon?.donations) setDonations(cDon.donations);

    try {
      const [resData, caseData, donData] = await Promise.all([
        apiFetch<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources"),
        apiFetch<{ cases: CaseItem[] }>("/cases", {
          passcode,
          authToken: session?.token,
        }),
        apiFetch<{ donations: DonationItem[] }>("/donations", {
          passcode,
          authToken: session?.token,
        }),
      ]);
      const allRes = (resData.resources || []).slice().sort((a, b) =>
        cleanResourceName(a.name).localeCompare(cleanResourceName(b.name))
      );
      setResources(allRes);
      if (resData.zones?.length) setZones(resData.zones);
      setCases(caseData.cases || []);
      setDonations(donData.donations || []);
      if (!didInitSelectionRef.current) {
        didInitSelectionRef.current = true;
        const ownId = session?.user?.shelterResourceId;
        if (ownId && allRes.some((r) => r.resourceId === ownId)) {
          setSelectedShelterId(ownId);
        }
      }
      setStockDrafts((prev) => {
        const next: Record<string, string> = resetDrafts ? {} : { ...prev };
        for (const r of allRes) {
          if (resetDrafts || next[r.resourceId] === undefined) {
            next[r.resourceId] = String(r.freeCount);
          }
        }
        return next;
      });
    } catch {
      // Silent retry on next 10s interval
    }
  }

  useEffect(() => {
    if (!authed) return;
    loadData(true);
    const timer = setInterval(() => {
      loadData(false);
    }, 10000);
    return () => clearInterval(timer);
  }, [authed, passcode, session?.token]);

  useEffect(() => {
    const ownId = session?.user?.role === "shelter" ? session.user.shelterResourceId || "" : "";
    const curId = ownId || selectedShelterId;
    const obj = resources.find((r) => r.resourceType === "SHELTER" && r.resourceId === curId);
    if (obj && needsShelterIdLoaded !== obj.resourceId) {
      setNeedsShelterIdLoaded(obj.resourceId);
      setNeedsDraft(obj.needs || { beds: 0, blankets: 0, jackets: 0, essentials: 0 });
    }
  }, [resources, selectedShelterId, session?.user?.role, session?.user?.shelterResourceId, needsShelterIdLoaded]);

  async function updateStock(resourceId: string, overrideValue?: number, customText?: string) {
    setMsg(null);
    const val = overrideValue !== undefined ? overrideValue : Number(stockDrafts[resourceId]);
    try {
      await apiFetch(`/resources/${resourceId}/stock`, {
        method: "POST",
        passcode,
        authToken: session?.token,
        body: { freeCount: val },
      });
      setMsg({ kind: "success", text: customText || `Updated free count for ${resourceId}.` });
      await loadData(true);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Stock update failed." });
    }
  }

  async function updateJacketsStock(resourceId: string, newCount: number, customText: string) {
    setMsg(null);
    try {
      await apiFetch(`/resources/${resourceId}/stock`, {
        method: "POST",
        passcode,
        authToken: session?.token,
        body: { jacketsCount: newCount },
      });
      setMsg({ kind: "success", text: customText });
      await loadData(false);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Jacket stock update failed." });
    }
  }

  async function saveShelterNeeds(shelterId: string) {
    setMsg(null);
    try {
      await apiFetch(`/resources/${shelterId}/needs`, {
        method: "POST",
        passcode,
        authToken: session?.token,
        body: needsDraft,
      });
      setMsg({ kind: "success", text: "Published live shelter needs to the Donate & Volunteer boards!" });
      await loadData(false);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Could not save needs." });
    }
  }

  async function confirmDonationReceipt(d: DonationItem) {
    setMsg(null);
    try {
      const res = await apiFetch<{ donation: DonationItem }>(`/donations/${d.donationId}/confirm-receipt`, {
        method: "POST",
        passcode,
        authToken: session?.token,
        body: {
          version: d.version,
          shelterId: d.targetShelterId,
        },
      });
      const applied = res.donation.stockApplied;
      setMsg({
        kind: "success",
        text: applied
          ? `${d.donationId} verified! +${applied.added} added to ${cleanResourceName(applied.resourceName)} and shelter needs updated.`
          : `${d.donationId} confirmed & closed!`,
      });
      await loadData(true);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Receipt confirmation failed." });
      await loadData(false);
    }
  }

  async function runCaseAction(caseId: string, action: string, extraBody: Record<string, unknown> = {}) {
    setMsg(null);
    const target = cases.find((c) => c.caseId === caseId);
    try {
      const res = await apiFetch<{ case: CaseItem }>(`/cases/${caseId}/${action}`, {
        method: "POST",
        passcode,
        authToken: session?.token,
        body: {
          version: target?.version,
          shelterId: selectedShelterId || target?.resourceId || "",
          ...extraBody,
        },
      });
      setMsg({
        kind: "success",
        text: `${caseId} updated → ${res.case.status}${res.case.resourceName ? ` (${res.case.resourceName})` : ""}`,
      });
      await loadData();
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Action failed." });
      await loadData();
    }
  }

  if (!authed) {
    if (
      session &&
      session.user.role === "shelter" &&
      (session.user.accountStatus || "APPROVED") !== "APPROVED"
    ) {
      return (
        <PendingApprovalCard
          session={session}
          onUpdated={(next) => {
            setSession(next);
            setAuthed((next.user.accountStatus || "APPROVED") === "APPROVED");
          }}
        />
      );
    }
    return (
      <RoleAuthCard
        role="shelter"
        title="Shelter Desk Login"
        onAccountSuccess={(s) => {
          setSession(s);
          setAuthed((s.user.accountStatus || "APPROVED") === "APPROVED");
        }}
        onPasscodeSuccess={(p) => {
          setPasscode(p);
          setAuthed(true);
        }}
      />
    );
  }

  const shelters = resources.filter((r) => r.resourceType === "SHELTER");
  const blanketHubs = resources.filter((r) => r.resourceType === "BLANKET_HUB");

  const ownShelterId = session?.user?.role === "shelter" ? session.user.shelterResourceId || "" : "";
  const ownHubId =
    session?.user?.role === "shelter"
      ? session.user.blanketHubResourceId || (ownShelterId ? ownShelterId.replace("SHELTER-", "HUB-") : "")
      : "";
  const activeShelterId = ownShelterId || selectedShelterId;
  const activeShelterObj = shelters.find((s) => s.resourceId === activeShelterId);

  const visibleShelters = activeShelterId
    ? shelters.filter((r) => r.resourceId === activeShelterId)
    : shelters;
  const visibleBlanketHubs = ownShelterId
    ? blanketHubs.filter((r) => r.resourceId === ownHubId)
    : selectedShelterId && activeShelterObj
    ? blanketHubs.filter((r) => r.zone === activeShelterObj.zone)
    : blanketHubs;

  const awaitingCases = cases.filter(
    (c) => c.status === "AWAITING_SHELTER" && (!activeShelterId || c.resourceId === activeShelterId)
  );
  const incomingCases = cases.filter(
    (c) =>
      c.type === "TRANSFER" &&
      c.status === "IN_TRANSIT" &&
      (!activeShelterId || c.resourceId === activeShelterId)
  );
  const incomingDonations = donations.filter(
    (d) =>
      (d.status === "AWAITING_RECEIPT" || d.status === "CLAIMED" || d.status === "IN_TRANSIT") &&
      (!activeShelterId || d.targetShelterId === activeShelterId)
  );
  const recentVerifiedDonations = donations
    .filter((d) => d.status === "CLOSED" && (!activeShelterId || d.targetShelterId === activeShelterId))
    .slice(0, 5);

  return (
    <div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0 }}>Shelter Desk</h1>
            <p className="muted" style={{ marginBottom: 0 }}>
              Note: <strong>Free count includes held beds</strong> (Available = Free − Held). Fresh
              shelters are tried first.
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
                setSelectedShelterId("");
                setNeedsShelterIdLoaded("");
                didInitSelectionRef.current = false;
                setAuthed(false);
              }}
              className="btn btn-secondary btn-sm"
            >
              <LogOut size={15} /> Logout
            </button>
          </div>
        </div>

        {ownShelterId ? (
          <div className="alert alert-info" style={{ marginTop: "1rem", marginBottom: 0 }}>
            Managing shelter:{" "}
            <strong>
              {cleanResourceName(activeShelterObj?.name) ||
                session?.user?.shelterName ||
                session?.user?.displayName}
            </strong>{" "}
            ({zoneLabel(activeShelterObj?.zone || session?.user?.zone || "", zones)}) · City-wide multi-shelter management lives on{" "}
            <Link href="/coordinator">Coordinator</Link>.
          </div>
        ) : (
          <div className="field" style={{ marginTop: "1rem", marginBottom: 0 }}>
            <label className="label">Acting As Shelter (Team Passcode View)</label>
            <select
              className="select"
              value={selectedShelterId}
              onChange={(e) => setSelectedShelterId(e.target.value)}
            >
              <option value="">All Shelters</option>
              {shelters.map((r) => (
                <option key={r.resourceId} value={r.resourceId}>
                  {cleanResourceName(r.name)} — {zoneLabel(r.zone, zones)} (Free {r.freeCount} incl. {r.heldCount} held)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <Toast message={msg} onClose={() => setMsg(null)} />

      {/* Shelter Bed Counts */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          {ownShelterId ? "Your Shelter Bed Inventory" : "Shelter Bed Inventory (Free includes Held)"}
        </h2>
        {visibleShelters.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>No shelter inventory record found yet.</p>
        ) : (
          <div className={visibleShelters.length === 1 ? "" : "grid-2"}>
            {visibleShelters.map((r) => (
              <ResourceInventoryCard
                key={r.resourceId}
                resource={r}
                zones={zones}
                draftValue={stockDrafts[r.resourceId] ?? String(r.freeCount)}
                highlighted={r.resourceId === activeShelterId}
                onDraftChange={(val) =>
                  setStockDrafts((prev) => ({ ...prev, [r.resourceId]: val }))
                }
                onSave={updateStock}
              />
            ))}
          </div>
        )}
      </div>

      {/* Blanket Hub Counts */}
      {visibleBlanketHubs.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>
            {ownShelterId ? "Your Blanket Desk Inventory" : "Blanket Hub Inventory (Free includes Held)"}
          </h2>
          <div className={visibleBlanketHubs.length === 1 ? "" : "grid-2"}>
            {visibleBlanketHubs.map((r) => (
              <ResourceInventoryCard
                key={r.resourceId}
                resource={r}
                zones={zones}
                draftValue={stockDrafts[r.resourceId] ?? String(r.freeCount)}
                highlighted={r.resourceId === ownHubId}
                onDraftChange={(val) =>
                  setStockDrafts((prev) => ({ ...prev, [r.resourceId]: val }))
                }
                onSave={updateStock}
                onSaveJackets={updateJacketsStock}
              />
            ))}
          </div>
        </div>
      )}

      {/* Shelter Needs Broadcaster (Mid-Route Logistics Signal) */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>What Our Shelter Needs Right Now</h2>
        <p className="muted">
          Updating these counts tells donors what to bring and alerts en-route volunteers immediately
          if your needs change mid-route.
        </p>
        {!activeShelterObj ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            Select a specific shelter in the dropdown above to publish or edit its current needs.
          </p>
        ) : (
          <div>
            <div className="grid-2">
              <div className="field">
                <label className="label">Beds / Cots Needed</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  className="input"
                  value={needsDraft.beds}
                  onChange={(e) =>
                    setNeedsDraft((p) => ({ ...p, beds: Math.max(0, Number(e.target.value) || 0) }))
                  }
                />
              </div>
              <div className="field">
                <label className="label">Blankets Needed</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  className="input"
                  value={needsDraft.blankets}
                  onChange={(e) =>
                    setNeedsDraft((p) => ({ ...p, blankets: Math.max(0, Number(e.target.value) || 0) }))
                  }
                />
              </div>
              <div className="field">
                <label className="label">Jackets / Sweaters Needed</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  className="input"
                  value={needsDraft.jackets}
                  onChange={(e) =>
                    setNeedsDraft((p) => ({ ...p, jackets: Math.max(0, Number(e.target.value) || 0) }))
                  }
                />
              </div>
              <div className="field">
                <label className="label">Winter Essentials Needed (Heaters / Mats)</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  className="input"
                  value={needsDraft.essentials}
                  onChange={(e) =>
                    setNeedsDraft((p) => ({ ...p, essentials: Math.max(0, Number(e.target.value) || 0) }))
                  }
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => saveShelterNeeds(activeShelterObj.resourceId)}
              className="btn btn-sm"
            >
              Publish Needs for {cleanResourceName(activeShelterObj.name)}
            </button>
          </div>
        )}
      </div>

      {/* Incoming Donations */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          <Gift size={19} style={{ verticalAlign: "text-bottom", marginRight: 7 }} />
          Incoming Donations (Auto-Adds Stock on Receipt)
        </h2>
        {incomingDonations.length === 0 ? (
          <p className="muted">No incoming donations for this shelter right now.</p>
        ) : (
          incomingDonations.map((d) => (
            <div key={d.donationId} className="card" style={{ background: "var(--surface-alt)" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{d.donationId}</strong>
                  <span className="badge badge-blanket">{d.category}</span>
                  <span className={`badge badge-${d.status}`}>{d.status}</span>
                </div>
                <span className="muted">
                  {d.deliveryMode === "SELF_DROP" ? "Donor Self-Drop" : `Volunteer: ${d.volunteer || "Pending"}`} ·{" "}
                  {formatTimeAgo(d.updatedAt || d.createdAt)}
                </span>
              </div>
              <p style={{ margin: "0.4rem 0" }}>
                <strong>{d.quantity}×</strong> {d.category}
                {d.itemDescription ? ` (${d.itemDescription})` : ""} →{" "}
                <strong>{cleanResourceName(d.targetShelterName)}</strong>
                {d.donorDisplayName ? ` · Donor: ${d.donorDisplayName}` : ""}
                {d.donorPhone ? ` · ${d.donorPhone}` : ""}
              </p>
              <button
                type="button"
                onClick={() => confirmDonationReceipt(d)}
                className="btn btn-success btn-sm"
              >
                <PackageCheck size={15} /> Confirm Receipt &amp; Auto-Add +{d.quantity} to Stock
              </button>
            </div>
          ))
        )}

        {recentVerifiedDonations.length > 0 && (
          <div style={{ marginTop: "0.75rem" }}>
            <p className="muted" style={{ fontSize: "0.84rem", marginBottom: "0.4rem" }}>
              Recently Verified Donations:
            </p>
            {recentVerifiedDonations.map((d) => (
              <p key={d.donationId} className="muted" style={{ margin: "0.2rem 0", fontSize: "0.84rem" }}>
                <strong>{d.donationId}</strong> — {d.receiptNote || `Verified +${d.quantity} ${d.category}`}
              </p>
            ))}
          </div>
        )}
      </div>

      {/* Pending Holds */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Pending Bed Holds (AWAITING_SHELTER)</h2>
        {awaitingCases.length === 0 ? (
          <p className="muted">No pending shelter holds for the selected shelter.</p>
        ) : (
          awaitingCases.map((c) => (
            <div key={c.caseId} className="card" style={{ background: "var(--surface-alt)" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{c.caseId}</strong>
                  <span className={`badge badge-${c.status}`}>{c.status}</span>
                  {c.overdueShelter && <span className="badge badge-overdue">OVERDUE 10m+</span>}
                  {c.followUpFlag && <span className="badge badge-followup">FOLLOW-UP</span>}
                </div>
                <span className="muted">v{c.version} · {zoneLabel(c.zone)}</span>
              </div>
              <p style={{ margin: "0.45rem 0" }}>
                <strong>Landmark:</strong> {c.landmark} · <strong>Held at:</strong> {cleanResourceName(c.resourceName)}
              </p>
              <div className="row">
                <button
                  className="btn btn-success btn-sm"
                  onClick={() => runCaseAction(c.caseId, "shelter-accept", { shelterId: c.resourceId })}
                >
                  <Check size={15} /> Accept Bed Hold
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => runCaseAction(c.caseId, "shelter-decline", { shelterId: c.resourceId })}
                >
                  <X size={15} /> Decline & Try Next
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => runCaseAction(c.caseId, "rematch", { shelterId: c.resourceId })}
                >
                  <ArrowRightLeft size={15} /> Re-match
                </button>
                <button
                  className="btn btn-warn btn-sm"
                  onClick={() => runCaseAction(c.caseId, "person-declines-shelter")}
                >
                  Person Declines → Blanket
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() =>
                    runCaseAction(c.caseId, "refer-emergency", { emergencyType: "MEDICAL" })
                  }
                >
                  <ShieldAlert size={14} /> Medical (112)
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Incoming IN_TRANSIT */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Incoming Transfers (IN_TRANSIT)</h2>
        {incomingCases.length === 0 ? (
          <p className="muted">No incoming transfers right now.</p>
        ) : (
          incomingCases.map((c) => (
            <div key={c.caseId} className="card" style={{ background: "var(--surface-alt)" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{c.caseId}</strong>
                  <span className={`badge badge-${c.status}`}>{c.status}</span>
                  {c.overdueTransit && <span className="badge badge-overdue">OVERDUE 10m+</span>}
                </div>
                <span className="muted">Volunteer: {c.volunteer || "—"}</span>
              </div>
              <p style={{ margin: "0.45rem 0" }}>
                <strong>From:</strong> {c.landmark} ({zoneLabel(c.zone)}) → <strong>{cleanResourceName(c.resourceName)}</strong>
              </p>
              <div className="row">
                <button
                  className="btn btn-success btn-sm"
                  onClick={() =>
                    runCaseAction(c.caseId, "shelter-confirm-arrival", { shelterId: c.resourceId })
                  }
                >
                  <Check size={15} /> Confirm Arrival (Close)
                </button>
                <button
                  className="btn btn-warn btn-sm"
                  onClick={() => runCaseAction(c.caseId, "person-declines-shelter")}
                >
                  Person Declines → Blanket
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
