"use client";

import { useEffect, useState } from "react";
import { Building2, Check, Copy, Gift, KeyRound, LogOut, PackageCheck, ShieldCheck, Ticket, UserCheck, X } from "lucide-react";
import { apiFetch, cleanResourceName, DonationItem, formatTimeAgo, PRESET_ZONES, readCachedApi, ResourceItem, ResourceNeeds, ZoneItem, zoneLabel } from "@/lib/api";
import { AuthUser } from "@/lib/auth";
import ResourceInventoryCard from "@/components/ResourceInventoryCard";
import ShelterFields from "@/components/ShelterFields";
import Toast, { ToastMessage } from "@/components/Toast";

interface InviteItem {
  code: string;
  role: "volunteer" | "shelter";
  note: string;
  status: "ACTIVE" | "USED" | "EXPIRED" | "REVOKED";
  createdAt?: string;
  expiresAt?: string;
  usedAt?: string;
  usedBy?: string;
}

export default function CoordinatorPage() {
  const [passcode, setPasscode] = useState("");
  const [inputCode, setInputCode] = useState("");
  const [authed, setAuthed] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [authErr, setAuthErr] = useState("");

  const [applications, setApplications] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [inviteRole, setInviteRole] = useState<"volunteer" | "shelter">("volunteer");
  const [inviteNote, setInviteNote] = useState("");
  const [expiresHours, setExpiresHours] = useState("24");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [resName, setResName] = useState("");
  const [resType, setResType] = useState<"SHELTER" | "BLANKET_HUB">("SHELTER");
  const [resZone, setResZone] = useState("NORTH_STATION");
  const [resNewZone, setResNewZone] = useState("");
  const [resAddr, setResAddr] = useState("");
  const [resCount, setResCount] = useState(5);
  const [resBlankets, setResBlankets] = useState(10);
  const [creatingRes, setCreatingRes] = useState(false);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [needsTargetId, setNeedsTargetId] = useState<string>("");
  const [needsLoadedForId, setNeedsLoadedForId] = useState<string>("");
  const [needsDraft, setNeedsDraft] = useState<ResourceNeeds>({
    beds: 0,
    blankets: 0,
    jackets: 0,
    essentials: 0,
  });
  const [msg, setMsg] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem("rb_coord_passcode");
    if (saved) {
      setPasscode(saved);
      setAuthed(true);
    }
  }, []);

  async function loadAll(codeOverride?: string, resetDrafts = false) {
    const cp = codeOverride ?? passcode;
    if (!cp) return;
    const cApps = readCachedApi<{ applications: AuthUser[] }>("/coordinator/applications", { coordinatorPasscode: cp });
    const cInv = readCachedApi<{ invites: InviteItem[] }>("/coordinator/invites", { coordinatorPasscode: cp });
    const cRes = readCachedApi<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources");
    const cDon = readCachedApi<{ donations: DonationItem[] }>("/donations", { coordinatorPasscode: cp });
    if (cApps?.applications) setApplications(cApps.applications);
    if (cInv?.invites) setInvites(cInv.invites);
    if (cRes?.resources?.length) {
      setResources(cRes.resources.slice().sort((a, b) => cleanResourceName(a.name).localeCompare(cleanResourceName(b.name))));
      if (cRes.zones?.length) setZones(cRes.zones);
    }
    if (cDon?.donations) setDonations(cDon.donations);

    try {
      const [appsRes, invRes, resData, donData] = await Promise.all([
        apiFetch<{ applications: AuthUser[] }>("/coordinator/applications", { coordinatorPasscode: cp }),
        apiFetch<{ invites: InviteItem[] }>("/coordinator/invites", { coordinatorPasscode: cp }),
        apiFetch<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources"),
        apiFetch<{ donations: DonationItem[] }>("/donations", { coordinatorPasscode: cp }),
      ]);
      setApplications(appsRes.applications || []);
      setInvites(invRes.invites || []);
      setDonations(donData.donations || []);
      const sortedRes = (resData.resources || []).slice().sort((a, b) =>
        cleanResourceName(a.name).localeCompare(cleanResourceName(b.name))
      );
      setResources(sortedRes);
      if (resData.zones?.length) setZones(resData.zones);
      setStockDrafts((prev) => {
        const next: Record<string, string> = resetDrafts ? {} : { ...prev };
        for (const r of sortedRes) {
          if (resetDrafts || next[r.resourceId] === undefined) {
            next[r.resourceId] = String(r.freeCount);
          }
        }
        return next;
      });
    } catch (err) {
      setMsg({
        kind: "danger",
        text: err instanceof Error ? err.message : "Could not load coordinator data.",
      });
    }
  }

  useEffect(() => {
    if (!authed) return;
    loadAll();
    const timer = setInterval(() => loadAll(), 15000);
    return () => clearInterval(timer);
  }, [authed, passcode]);

  useEffect(() => {
    const sheltersList = resources.filter((r) => r.resourceType === "SHELTER");
    const targetId = needsTargetId || sheltersList[0]?.resourceId || "";
    const obj = sheltersList.find((s) => s.resourceId === targetId);
    if (obj && needsLoadedForId !== obj.resourceId) {
      setNeedsLoadedForId(obj.resourceId);
      setNeedsDraft(obj.needs || { beds: 0, blankets: 0, jackets: 0, essentials: 0 });
    }
  }, [resources, needsTargetId, needsLoadedForId]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setAuthErr("");
    setLoadingAuth(true);
    try {
      await apiFetch("/coordinator/verify", {
        method: "POST",
        body: { passcode: inputCode },
      });
      sessionStorage.setItem("rb_coord_passcode", inputCode);
      setPasscode(inputCode);
      setAuthed(true);
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Invalid Coordinator passcode.");
    } finally {
      setLoadingAuth(false);
    }
  }

  async function generateInvite(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setCreatingInvite(true);
    try {
      const res = await apiFetch<{ invite: InviteItem }>("/coordinator/invites", {
        method: "POST",
        coordinatorPasscode: passcode,
        body: {
          role: inviteRole,
          note: inviteNote,
          expiresHours: Number(expiresHours) || 24,
        },
      });
      setInviteNote("");
      setMsg({
        kind: "success",
        text: `Created single-use ${res.invite.role} invite: ${res.invite.code}`,
      });
      await loadAll();
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Failed to create invite." });
    } finally {
      setCreatingInvite(false);
    }
  }

  async function revokeInvite(code: string) {
    setMsg(null);
    try {
      await apiFetch(`/coordinator/invites/${code}/revoke`, {
        method: "POST",
        coordinatorPasscode: passcode,
      });
      setMsg({ kind: "success", text: `Revoked invite ${code}.` });
      await loadAll();
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Failed to revoke invite." });
    }
  }

  async function decideApplication(username: string, decision: "approve" | "reject") {
    setMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>(
        `/coordinator/applications/${username}/decide`,
        {
          method: "POST",
          coordinatorPasscode: passcode,
          body: { decision, note: decisionNotes[username] || "" },
        }
      );
      setMsg({
        kind: "success",
        text: `@${res.user.username} marked ${res.user.accountStatus}.`,
      });
      await loadAll();
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Decision failed." });
    }
  }

  function copyCode(code: string) {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  }

  async function createResource(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setCreatingRes(true);
    try {
      const res = await apiFetch<{ resource: { name: string; zone: string; freeCount: number } }>(
        "/coordinator/resources",
        {
          method: "POST",
          coordinatorPasscode: passcode,
          body: {
            name: resName,
            resourceType: resType,
            zone: resZone === "__NEW__" ? "" : resZone,
            newZone: resZone === "__NEW__" ? resNewZone : "",
            addressHint: resAddr,
            freeCount: resCount,
            ...(resType === "SHELTER" ? { initialBlankets: resBlankets } : {}),
          },
        }
      );
      setResName("");
      setResNewZone("");
      setResAddr("");
      setMsg({
        kind: "success",
        text: `Added ${res.resource.name} (${res.resource.freeCount} free) — now live for Reporters & Shelters!`,
      });
      await loadAll(undefined, true);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Failed to add shelter." });
    } finally {
      setCreatingRes(false);
    }
  }

  async function updateStock(resourceId: string, overrideValue?: number, customText?: string) {
    setMsg(null);
    const val = overrideValue !== undefined ? overrideValue : Number(stockDrafts[resourceId]);
    try {
      await apiFetch(`/resources/${resourceId}/stock`, {
        method: "POST",
        coordinatorPasscode: passcode,
        body: { freeCount: val },
      });
      setMsg({ kind: "success", text: customText || `Updated free count for ${resourceId}.` });
      await loadAll(undefined, true);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Stock update failed." });
    }
  }

  async function updateJacketsStock(resourceId: string, newCount: number, customText: string) {
    setMsg(null);
    try {
      await apiFetch(`/resources/${resourceId}/stock`, {
        method: "POST",
        coordinatorPasscode: passcode,
        body: { jacketsCount: newCount },
      });
      setMsg({ kind: "success", text: customText });
      await loadAll(undefined, false);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Jacket stock update failed." });
    }
  }

  async function saveShelterNeeds(shelterId: string) {
    setMsg(null);
    try {
      await apiFetch(`/resources/${shelterId}/needs`, {
        method: "POST",
        coordinatorPasscode: passcode,
        body: needsDraft,
      });
      setMsg({ kind: "success", text: `Updated live shelter needs for ${shelterId}.` });
      await loadAll(undefined, false);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Could not save needs." });
    }
  }

  async function confirmDonationReceipt(d: DonationItem) {
    setMsg(null);
    try {
      const res = await apiFetch<{ donation: DonationItem }>(`/donations/${d.donationId}/confirm-receipt`, {
        method: "POST",
        coordinatorPasscode: passcode,
        body: { version: d.version, shelterId: d.targetShelterId },
      });
      const applied = res.donation.stockApplied;
      setMsg({
        kind: "success",
        text: applied
          ? `${d.donationId} verified! +${applied.added} added to ${cleanResourceName(applied.resourceName)}.`
          : `${d.donationId} confirmed & closed!`,
      });
      await loadAll(undefined, true);
    } catch (err) {
      setMsg({ kind: "danger", text: err instanceof Error ? err.message : "Receipt confirmation failed." });
    }
  }

  if (!authed) {
    return (
      <div className="card" style={{ maxWidth: 480, margin: "1.5rem auto" }}>
        <div className="row" style={{ marginBottom: "0.5rem" }}>
          <ShieldCheck size={22} color="#0f766e" />
          <h1 style={{ margin: 0, fontSize: "1.35rem" }}>City Coordinator Console</h1>
        </div>
        <p className="muted">
          Sign in with the City Coordinator passcode to approve pending volunteers &amp; shelters
          and issue single-use expiring invite codes.
        </p>

        {authErr && <div className="alert alert-danger">{authErr}</div>}

        <form onSubmit={handleUnlock}>
          <div className="field">
            <label className="label">Coordinator Passcode</label>
            <input
              type="password"
              className="input"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder="Enter Coordinator passcode"
              required
            />
          </div>
          <button type="submit" className="btn" disabled={loadingAuth} style={{ width: "100%" }}>
            <KeyRound size={16} /> {loadingAuth ? "Verifying..." : "Unlock Coordinator Desk"}
          </button>
        </form>
      </div>
    );
  }

  const pendingApps = applications.filter((a) => a.accountStatus === "PENDING");
  const reviewedApps = applications.filter((a) => a.accountStatus !== "PENDING");
  const shelters = resources.filter((r) => r.resourceType === "SHELTER");
  const blanketHubs = resources.filter((r) => r.resourceType === "BLANKET_HUB");
  const pendingDonations = donations.filter(
    (d) => d.status === "OPEN" || d.status === "CLAIMED" || d.status === "IN_TRANSIT" || d.status === "AWAITING_RECEIPT"
  );
  const effectiveNeedsTargetId = needsTargetId || shelters[0]?.resourceId || "";
  const activeNeedsShelter = shelters.find((s) => s.resourceId === effectiveNeedsTargetId);

  return (
    <div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0 }}>City Coordinator Console</h1>
            <p className="muted" style={{ marginBottom: 0 }}>
              Approve new volunteers &amp; shelter wardens or generate single-use expiring invite codes.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              sessionStorage.removeItem("rb_coord_passcode");
              setPasscode("");
              setAuthed(false);
            }}
          >
            <LogOut size={15} /> Logout
          </button>
        </div>
      </div>

      <Toast message={msg} onClose={() => setMsg(null)} />

      {/* Pending Applications */}
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
          <div className="row">
            <UserCheck size={20} color="#0f766e" />
            <h2 style={{ margin: 0 }}>Pending Onboarding Requests ({pendingApps.length})</h2>
          </div>
        </div>

        {pendingApps.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            No pending requests right now. New volunteers or shelter staff who sign up without an
            invite code appear here automatically.
          </p>
        ) : (
          pendingApps.map((app) => (
            <div
              key={app.username}
              className="card"
              style={{ background: "var(--surface-alt)", marginBottom: "0.75rem" }}
            >
              <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.4rem" }}>
                <div className="row">
                  <strong>{app.displayName}</strong>
                  <span className="muted">@{app.username}</span>
                  <span className="badge badge-OPEN" style={{ textTransform: "uppercase" }}>
                    {app.role}
                  </span>
                </div>
                <span className="muted">{formatTimeAgo(app.createdAt)}</span>
              </div>
              {(app.affiliation || app.role === "shelter") && (
                <p className="muted" style={{ margin: "0 0 0.6rem" }}>
                  {app.role === "shelter" && (
                    <>
                      <strong>New Shelter:</strong> {app.shelterName || app.displayName} ·{" "}
                      <strong>Zone:</strong> {app.zoneLabel || app.zone || "North Station"}
                      {app.addressHint ? ` · ${app.addressHint}` : ""}
                      {" · "}
                    </>
                  )}
                  {app.affiliation && (
                    <>
                      <strong>Affiliation:</strong> {app.affiliation}
                    </>
                  )}
                </p>
              )}
              <div className="row">
                <input
                  className="input"
                  style={{ flex: "1 1 220px" }}
                  placeholder="Optional coordinator note (e.g. Verified ID at Gate 2)"
                  value={decisionNotes[app.username] || ""}
                  onChange={(e) =>
                    setDecisionNotes((prev) => ({ ...prev, [app.username]: e.target.value }))
                  }
                />
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={() => decideApplication(app.username, "approve")}
                >
                  <Check size={15} /> Approve
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => decideApplication(app.username, "reject")}
                >
                  <X size={15} /> Decline
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Generate Single-Use Invite */}
      <div className="card">
        <div className="row" style={{ marginBottom: "0.75rem" }}>
          <Ticket size={20} color="#b45309" />
          <h2 style={{ margin: 0 }}>Single-Use Expiring Invite Codes</h2>
        </div>

        <form onSubmit={generateInvite} className="grid-3" style={{ alignItems: "end", marginBottom: "1rem" }}>
          <div>
            <label className="label">Target Role</label>
            <select
              className="select"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as "volunteer" | "shelter")}
            >
              <option value="volunteer">Volunteer</option>
              <option value="shelter">Shelter Staff</option>
            </select>
          </div>
          <div>
            <label className="label">Label / Team Note (optional)</label>
            <input
              className="input"
              placeholder="e.g. Asha NGO Night Shift"
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
            />
          </div>
          <div className="row">
            <div style={{ flex: 1 }}>
              <label className="label">Expires In</label>
              <select
                className="select"
                value={expiresHours}
                onChange={(e) => setExpiresHours(e.target.value)}
              >
                <option value="6">6 hours</option>
                <option value="24">24 hours</option>
                <option value="72">3 days</option>
                <option value="168">7 days</option>
              </select>
            </div>
            <button type="submit" className="btn btn-sm" disabled={creatingInvite}>
              {creatingInvite ? "Creating..." : "Generate Code"}
            </button>
          </div>
        </form>

        {invites.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            No single-use invites generated yet. Generate one above and share it privately via WhatsApp/SMS.
          </p>
        ) : (
          <div className="grid-2">
            {invites.map((inv) => (
              <div
                key={inv.code}
                className="card"
                style={{ background: "var(--surface-alt)", marginBottom: 0 }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong style={{ letterSpacing: "0.04em" }}>{inv.code}</strong>
                  <span
                    className={`badge ${
                      inv.status === "ACTIVE"
                        ? "badge-CLOSED"
                        : inv.status === "USED"
                        ? "badge-IN_TRANSIT"
                        : "badge-CANCELLED"
                    }`}
                  >
                    {inv.status}
                  </span>
                </div>
                <p className="muted" style={{ margin: "0.35rem 0" }}>
                  Role: <strong style={{ textTransform: "capitalize" }}>{inv.role}</strong>
                  {inv.note ? ` · ${inv.note}` : ""}
                </p>
                <p className="muted" style={{ margin: "0 0 0.6rem", fontSize: "0.82rem" }}>
                  {inv.usedBy
                    ? `Used by @${inv.usedBy}`
                    : `Created ${formatTimeAgo(inv.createdAt)}`}
                </p>
                {inv.status === "ACTIVE" && (
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => copyCode(inv.code)}
                    >
                      <Copy size={14} /> {copiedCode === inv.code ? "Copied!" : "Copy Code"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => revokeInvite(inv.code)}
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Register New Shelter / Blanket Hub */}
      <div className="card">
        <div className="row" style={{ marginBottom: "0.75rem" }}>
          <Building2 size={20} color="#0f766e" />
          <h2 style={{ margin: 0 }}>Add New Shelter / Blanket Hub</h2>
        </div>
        <p className="muted">
          Add a new shelter or blanket hub directly to the live network (you can also create a new zone like{" "}
          <strong>College Square</strong>).
        </p>
        <form onSubmit={createResource}>
          <div className="grid-2">
            <div className="field">
              <label className="label">Resource Type</label>
              <select
                className="select"
                value={resType}
                onChange={(e) => setResType(e.target.value as "SHELTER" | "BLANKET_HUB")}
              >
                <option value="SHELTER">Night Shelter (Beds)</option>
                <option value="BLANKET_HUB">Blanket Hub (Blanket Sets)</option>
              </select>
            </div>
            <div className="field">
              <label className="label">Shelter / Hub Name *</label>
              <input
                className="input"
                placeholder="e.g. College Square Night Shelter"
                value={resName}
                onChange={(e) => setResName(e.target.value)}
                required
              />
            </div>
          </div>

          <ShelterFields
            zone={resZone}
            setZone={setResZone}
            newZone={resNewZone}
            setNewZone={setResNewZone}
            addressHint={resAddr}
            setAddressHint={setResAddr}
            initialBeds={resCount}
            setInitialBeds={setResCount}
            bedsLabel={resType === "SHELTER" ? "Starting Free Beds" : "Starting Free Blankets"}
            initialBlankets={resType === "SHELTER" ? resBlankets : undefined}
            setInitialBlankets={resType === "SHELTER" ? setResBlankets : undefined}
          />

          <button type="submit" className="btn btn-sm" disabled={creatingRes}>
            {creatingRes ? "Adding..." : "Add to Live Network"}
          </button>
        </form>
      </div>

      {/* All Shelters & Blanket Hubs Management */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>All Shelters Bed Inventory ({shelters.length})</h2>
        <p className="muted">
          Coordinator view across every shelter in the network. Individual shelters only see their own desk on Shelter Desk.
        </p>
        <div className="grid-2">
          {shelters.map((r) => (
            <ResourceInventoryCard
              key={r.resourceId}
              resource={r}
              zones={zones}
              draftValue={stockDrafts[r.resourceId] ?? String(r.freeCount)}
              onDraftChange={(val) =>
                setStockDrafts((prev) => ({ ...prev, [r.resourceId]: val }))
              }
              onSave={updateStock}
            />
          ))}
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>All Blanket &amp; Jacket Hubs Inventory ({blanketHubs.length})</h2>
        <div className="grid-2">
          {blanketHubs.map((r) => (
            <ResourceInventoryCard
              key={r.resourceId}
              resource={r}
              zones={zones}
              draftValue={stockDrafts[r.resourceId] ?? String(r.freeCount)}
              onDraftChange={(val) =>
                setStockDrafts((prev) => ({ ...prev, [r.resourceId]: val }))
              }
              onSave={updateStock}
              onSaveJackets={updateJacketsStock}
            />
          ))}
        </div>
      </div>

      {/* City-Wide Shelter Needs Override */}
      {shelters.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Manage Any Shelter&apos;s Live Needs</h2>
          <div className="field">
            <label className="label">Select Shelter</label>
            <select
              className="select"
              value={effectiveNeedsTargetId}
              onChange={(e) => {
                setNeedsTargetId(e.target.value);
                setNeedsLoadedForId("");
              }}
            >
              {shelters.map((s) => (
                <option key={s.resourceId} value={s.resourceId}>
                  {cleanResourceName(s.name)} ({zoneLabel(s.zone, zones)})
                </option>
              ))}
            </select>
          </div>
          {activeNeedsShelter && (
            <div>
              <div className="grid-2">
                {(["beds", "blankets", "jackets", "essentials"] as const).map((k) => (
                  <div key={k} className="field">
                    <label className="label">{k.charAt(0).toUpperCase() + k.slice(1)} Needed</label>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      className="input"
                      value={needsDraft[k]}
                      onChange={(e) =>
                        setNeedsDraft((p) => ({
                          ...p,
                          [k]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => saveShelterNeeds(activeNeedsShelter.resourceId)}
              >
                Publish Needs for {cleanResourceName(activeNeedsShelter.name)}
              </button>
            </div>
          )}
        </div>
      )}

      {/* City-Wide Pending Donations */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          <Gift size={19} style={{ verticalAlign: "text-bottom", marginRight: 7 }} />
          City-Wide Pending Donations ({pendingDonations.length})
        </h2>
        {pendingDonations.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            No active donation pledges across the city right now.
          </p>
        ) : (
          pendingDonations.map((d) => (
            <div key={d.donationId} className="card" style={{ background: "var(--surface-alt)" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{d.donationId}</strong>
                  <span className="badge badge-blanket">{d.category}</span>
                  <span className={`badge badge-${d.status}`}>{d.status}</span>
                </div>
                <span className="muted">
                  {zoneLabel(d.targetZone, zones)} · {formatTimeAgo(d.updatedAt || d.createdAt)}
                </span>
              </div>
              <p style={{ margin: "0.4rem 0" }}>
                <strong>{d.quantity}×</strong> {d.category}
                {d.itemDescription ? ` (${d.itemDescription})` : ""} →{" "}
                <strong>{cleanResourceName(d.targetShelterName)}</strong>
                {d.volunteer ? ` · Volunteer: ${d.volunteer}` : ""}
              </p>
              {(d.status === "AWAITING_RECEIPT" || d.status === "CLAIMED" || d.status === "IN_TRANSIT") && (
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={() => confirmDonationReceipt(d)}
                >
                  <PackageCheck size={15} /> Confirm Receipt &amp; Auto-Add +{d.quantity}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Reviewed History */}
      {reviewedApps.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Reviewed Staff Directory ({reviewedApps.length})</h2>
          <div className="grid-2">
            {reviewedApps.slice(0, 12).map((app) => (
              <div
                key={app.username}
                className="card"
                style={{ background: "var(--surface-alt)", marginBottom: 0 }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>
                    {app.displayName} <span className="muted">@{app.username}</span>
                  </strong>
                  <span
                    className={`badge ${
                      app.accountStatus === "APPROVED" ? "badge-CLOSED" : "badge-CANCELLED"
                    }`}
                  >
                    {app.accountStatus}
                  </span>
                </div>
                <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.85rem" }}>
                  Role: {app.role}
                  {app.inviteCodeUsed ? ` · via ${app.inviteCodeUsed}` : " · via Coordinator Approval"}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
