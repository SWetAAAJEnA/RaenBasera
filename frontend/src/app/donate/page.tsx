"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Gift,
  HandHeart,
  MapPin,
  PackageCheck,
  Share2,
  Truck,
} from "lucide-react";
import {
  apiFetch,
  cleanResourceName,
  DonationItem,
  formatTimeAgo,
  mapsSearchUrl,
  readCachedApi,
  ResourceItem,
  whatsappShareUrl,
  ZoneItem,
  zoneLabel,
} from "@/lib/api";
import { AuthSession, getStoredSession, subscribeAuthChange } from "@/lib/auth";
import HelplineBanner from "@/components/HelplineBanner";

type DonationCategory = "BEDS" | "BLANKETS" | "JACKETS" | "ESSENTIALS";
type DeliveryMode = "SELF_DROP" | "VOLUNTEER_PICKUP";

const CATEGORY_META: {
  id: DonationCategory;
  label: string;
  needKey: "beds" | "blankets" | "jackets" | "essentials";
  placeholder: string;
}[] = [
  { id: "BLANKETS", label: "Blankets", needKey: "blankets", placeholder: "e.g. 4 heavy fleece blankets" },
  { id: "JACKETS", label: "Jackets / Sweaters", needKey: "jackets", placeholder: "e.g. 3 winter coats & wool sweaters" },
  { id: "BEDS", label: "Folding Beds / Cots", needKey: "beds", placeholder: "e.g. 2 portable folding cots + mattresses" },
  { id: "ESSENTIALS", label: "Winter Essentials", needKey: "essentials", placeholder: "e.g. Room heater, thermal innerwear, gloves, mats" },
];

export default function DonatePage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [zones, setZones] = useState<ZoneItem[]>([]);
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [category, setCategory] = useState<DonationCategory>("JACKETS");
  const [itemDescription, setItemDescription] = useState("");
  const [quantity, setQuantity] = useState(2);
  const [targetShelterId, setTargetShelterId] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("SELF_DROP");
  const [pickupAddress, setPickupAddress] = useState("");
  const [donorName, setDonorName] = useState("");
  const [donorPhone, setDonorPhone] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [createdDonation, setCreatedDonation] = useState<DonationItem | null>(null);

  useEffect(() => {
    const init = getStoredSession();
    setSession(init);
    if (init?.user?.displayName) setDonorName(init.user.displayName);
    if (init?.user?.phone) setDonorPhone(init.user.phone);
    return subscribeAuthChange(() => {
      const next = getStoredSession();
      setSession(next);
      if (next?.user?.displayName) setDonorName((prev) => prev || next.user.displayName);
      if (next?.user?.phone) setDonorPhone((prev) => prev || next.user.phone || "");
    });
  }, []);

  const loadData = useCallback(async () => {
    const auth = getStoredSession()?.token;
    const cRes = readCachedApi<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources");
    if (cRes?.resources?.length) {
      setResources(cRes.resources);
      if (cRes.zones?.length) setZones(cRes.zones);
      const sheltersOnly = cRes.resources.filter((r) => r.resourceType === "SHELTER");
      setTargetShelterId((prev) =>
        prev && sheltersOnly.some((s) => s.resourceId === prev)
          ? prev
          : sheltersOnly[0]?.resourceId || ""
      );
      setLoading(false);
    }
    const cDon = readCachedApi<{ donations: DonationItem[] }>("/donations", { authToken: auth });
    if (cDon?.donations) setDonations(cDon.donations);

    try {
      const [resData, donData] = await Promise.all([
        apiFetch<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources"),
        apiFetch<{ donations: DonationItem[] }>("/donations", { authToken: auth }),
      ]);
      const allRes = resData.resources || [];
      setResources(allRes);
      if (resData.zones?.length) setZones(resData.zones);
      setDonations(donData.donations || []);
      const sheltersOnly = allRes.filter((r) => r.resourceType === "SHELTER");
      setTargetShelterId((prev) => {
        if (prev && sheltersOnly.some((s) => s.resourceId === prev)) return prev;
        return sheltersOnly[0]?.resourceId || "";
      });
    } catch {
      // Ignore transient refresh failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 10000);
    return () => clearInterval(timer);
  }, [loadData]);

  const shelters = useMemo(
    () => resources.filter((r) => r.resourceType === "SHELTER"),
    [resources]
  );
  const hubs = useMemo(
    () => resources.filter((r) => r.resourceType === "BLANKET_HUB"),
    [resources]
  );

  function companionHubFor(shelter: ResourceItem): ResourceItem | undefined {
    if (shelter.resourceId.startsWith("SHELTER-")) {
      const prefId = `HUB-${shelter.resourceId.slice("SHELTER-".length)}`;
      const exact = hubs.find((h) => h.resourceId === prefId);
      if (exact) return exact;
    }
    return hubs.find((h) => h.zone === shelter.zone);
  }

  const activeCategoryMeta = CATEGORY_META.find((c) => c.id === category)!;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    if (!targetShelterId) {
      setErrorMsg("Please select a destination shelter.");
      return;
    }
    if (category === "ESSENTIALS" && itemDescription.trim().length < 2) {
      setErrorMsg("Please describe the winter essential (e.g. Room Heater, Thermals, Sleeping Mat).");
      return;
    }
    if (deliveryMode === "VOLUNTEER_PICKUP") {
      if (pickupAddress.trim().length < 5) {
        setErrorMsg("Please enter a pickup address so a volunteer can find you.");
        return;
      }
      if (!donorPhone.trim()) {
        setErrorMsg("Please provide a phone number for volunteer pickup coordination.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const auth = getStoredSession()?.token;
      const res = await apiFetch<{ donation: DonationItem }>("/donations", {
        method: "POST",
        authToken: auth,
        body: {
          category,
          itemDescription: itemDescription.trim(),
          quantity,
          deliveryMode,
          targetShelterId,
          pickupAddress: deliveryMode === "VOLUNTEER_PICKUP" ? pickupAddress.trim() : "",
          donorName: donorName.trim(),
          donorPhone: donorPhone.trim(),
        },
      });
      setCreatedDonation(res.donation);
      setDonations((prev) => [res.donation, ...prev.filter((x) => x.donationId !== res.donation.donationId)]);
      try {
        const stored = JSON.parse(localStorage.getItem("rb_recent_donations") || "[]") as {
          donationId: string;
          donorToken: string;
        }[];
        const next = [
          { donationId: res.donation.donationId, donorToken: res.donation.donorToken || "" },
          ...stored.filter((x) => x.donationId !== res.donation.donationId),
        ].slice(0, 12);
        localStorage.setItem("rb_recent_donations", JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      setItemDescription("");
      setPickupAddress("");
      await loadData();
      setDonations((prev) =>
        prev.some((x) => x.donationId === res.donation.donationId) ? prev : [res.donation, ...prev]
      );
    } catch (err) {
      setErrorMsg((err as Error).message || "Failed to record donation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <HelplineBanner compact />

      <div className="card">
        <h1 style={{ marginTop: 0, marginBottom: "0.25rem" }}>Donate Winter Essentials</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          Give beds, blankets, jackets/sweaters, or heaters directly to a shelter or via volunteer
          pickup.
        </p>

        {session ? (
          <div className="alert alert-info" style={{ padding: "0.55rem 0.85rem", fontSize: "0.86rem" }}>
            <Award size={15} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
            Signed in as <strong>{session.user.displayName}</strong> — verified donations earn{" "}
            <Link href="/account">Donation Milestone Badges &amp; Certificate</Link>.
          </div>
        ) : (
          <p className="muted" style={{ fontSize: "0.86rem", marginBottom: 0 }}>
            Donating without an account works too!{" "}
            <Link href="/account">Sign in optionally</Link> to collect Donor Badges and printable
            certificates across devices.
          </p>
        )}
      </div>

      {/* Live Shelter Needs & Collection Points */}
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
          <h2 style={{ margin: 0 }}>Live Shelter Needs &amp; Collection Points</h2>
          <span className="muted" style={{ fontSize: "0.84rem" }}>
            Click a shelter to pre-select it below
          </span>
        </div>

        {loading && shelters.length === 0 ? (
          <p className="muted">Loading shelter inventory &amp; needs...</p>
        ) : (
          <div className="grid-2">
            {shelters.map((s) => {
              const hub = companionHubFor(s);
              const needs = s.needs || { beds: 0, blankets: 0, jackets: 0, essentials: 0 };
              const totalNeed = needs.beds + needs.blankets + needs.jackets + needs.essentials;
              const selected = targetShelterId === s.resourceId;
              return (
                <div
                  key={s.resourceId}
                  onClick={() => setTargetShelterId(s.resourceId)}
                  className="card"
                  style={{
                    marginBottom: 0,
                    cursor: "pointer",
                    background: selected ? "#f0fdfa" : "var(--surface-alt)",
                    borderColor: selected ? "#0f766e" : undefined,
                  }}
                >
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{cleanResourceName(s.name)}</strong>
                    <div className="row" style={{ gap: "0.45rem" }}>
                      <span className="muted" style={{ fontSize: "0.82rem" }}>
                        <MapPin size={12} style={{ verticalAlign: "middle", marginRight: 3 }} />
                        {zoneLabel(s.zone, zones)}
                      </span>
                      <a
                        href={mapsSearchUrl(
                          `${cleanResourceName(s.name)}, ${cleanResourceName(s.addressHint) || zoneLabel(s.zone, zones)}`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="zone-chip"
                        style={{ fontSize: "0.75rem", padding: "0.15rem 0.45rem" }}
                      >
                        Directions ↗
                      </a>
                    </div>
                  </div>
                  <p className="muted" style={{ margin: "0.3rem 0", fontSize: "0.83rem" }}>
                    <strong>On Hand:</strong> {s.availableCount} beds ·{" "}
                    {hub ? `${hub.availableCount} blankets · ${hub.jacketsAvailable ?? 0} jackets` : "Shelter hub"}{" "}
                    · {s.essentialsCount ?? 0} essentials
                  </p>
                  <div className="row" style={{ marginTop: "0.4rem", gap: "0.35rem" }}>
                    {totalNeed === 0 ? (
                      <span className="badge badge-closed">Stocked (no urgent ask)</span>
                    ) : (
                      <>
                        {needs.beds > 0 && <span className="badge badge-open">Needs {needs.beds} Beds</span>}
                        {needs.blankets > 0 && (
                          <span className="badge badge-open">Needs {needs.blankets} Blankets</span>
                        )}
                        {needs.jackets > 0 && (
                          <span className="badge badge-awaiting">Needs {needs.jackets} Jackets</span>
                        )}
                        {needs.essentials > 0 && (
                          <span className="badge badge-claimed">Needs {needs.essentials} Essentials</span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Created confirmation */}
      {createdDonation && (
        <div className="card" style={{ borderColor: "#0f766e", background: "#f0fdfa" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0, color: "#0f766e" }}>
              <CheckCircle2 size={20} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
              Donation Registered — {createdDonation.donationId}
            </h2>
            <span className={`badge badge-${createdDonation.status}`}>{createdDonation.status}</span>
          </div>
          <p style={{ margin: "0.5rem 0" }}>
            <strong>
              {createdDonation.quantity} × {createdDonation.category}
            </strong>
            {createdDonation.itemDescription ? ` (${createdDonation.itemDescription})` : ""} →{" "}
            <strong>{cleanResourceName(createdDonation.targetShelterName)}</strong> (
            {zoneLabel(createdDonation.targetZone, zones)})
          </p>
          <p className="muted" style={{ margin: "0 0 0.75rem" }}>
            {createdDonation.deliveryMode === "SELF_DROP"
              ? "Please bring the bundle to the shelter desk and share this ID (" +
                createdDonation.donationId +
                ") so the warden can confirm receipt and auto-update shelter stock."
              : "Your pickup request is now live on the Volunteer Dispatch queue. A verified volunteer will claim it and deliver it to the shelter."}
          </p>
          <div className="row">
            <Link href="/track" className="btn btn-sm">
              Track Donation Status <ArrowRight size={14} />
            </Link>
            <a
              href={whatsappShareUrl(
                `RaenBasera Donation ${createdDonation.donationId}: ${createdDonation.quantity}x ${createdDonation.category} for ${cleanResourceName(createdDonation.targetShelterName)} (${zoneLabel(createdDonation.targetZone, zones)})`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-success btn-sm"
            >
              <Share2 size={14} /> Share on WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setCreatedDonation(null)}
              className="btn btn-secondary btn-sm"
            >
              Make Another Donation
            </button>
          </div>
        </div>
      )}

      {/* Donation Form */}
      <form onSubmit={handleSubmit} className="card">
        <h2 style={{ marginTop: 0 }}>
          <Gift size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
          Submit a Donation Pledge
        </h2>

        {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

        <div className="field">
          <label className="label">1. What would you like to donate?</label>
          <div className="row">
            {CATEGORY_META.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`btn btn-sm ${category === cat.id ? "" : "btn-secondary"}`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="label">
              2. Quantity (1–50){" "}
              {category === "ESSENTIALS" ? "items/sets" : category.toLowerCase()}
            </label>
            <input
              type="number"
              min={1}
              max={50}
              className="input"
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
            />
          </div>

          <div className="field">
            <label className="label">
              3. Item Details {category === "ESSENTIALS" ? "*" : "(optional)"}
            </label>
            <input
              className="input"
              placeholder={activeCategoryMeta.placeholder}
              value={itemDescription}
              onChange={(e) => setItemDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label className="label">4. Choose Destination Shelter</label>
          <select
            className="select"
            value={targetShelterId}
            onChange={(e) => setTargetShelterId(e.target.value)}
          >
            {shelters.map((s) => {
              const need = Number(s.needs?.[activeCategoryMeta.needKey] || 0);
              const needTag = need > 0 ? ` · Shelter asks for ${need}` : "";
              return (
                <option key={s.resourceId} value={s.resourceId}>
                  {cleanResourceName(s.name)} ({zoneLabel(s.zone, zones)}
                  {needTag})
                </option>
              );
            })}
          </select>
        </div>

        <div className="field">
          <label className="label">5. Delivery Method</label>
          <div className="grid-2">
            <button
              type="button"
              onClick={() => setDeliveryMode("SELF_DROP")}
              className="card"
              style={{
                textAlign: "left",
                marginBottom: 0,
                cursor: "pointer",
                borderColor: deliveryMode === "SELF_DROP" ? "#0f766e" : undefined,
                background: deliveryMode === "SELF_DROP" ? "#f0fdfa" : "var(--surface-alt)",
              }}
            >
              <div className="row">
                <PackageCheck size={18} color="#0f766e" />
                <strong>I will drop it off myself</strong>
              </div>
              <p className="muted" style={{ margin: "0.3rem 0 0", fontSize: "0.83rem" }}>
                Drop the items off at the shelter desk and share your donation ID.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode("VOLUNTEER_PICKUP")}
              className="card"
              style={{
                textAlign: "left",
                marginBottom: 0,
                cursor: "pointer",
                borderColor: deliveryMode === "VOLUNTEER_PICKUP" ? "#0f766e" : undefined,
                background: deliveryMode === "VOLUNTEER_PICKUP" ? "#f0fdfa" : "var(--surface-alt)",
              }}
            >
              <div className="row">
                <Truck size={18} color="#0f766e" />
                <strong>Request a Volunteer Pickup</strong>
              </div>
              <p className="muted" style={{ margin: "0.3rem 0 0", fontSize: "0.83rem" }}>
                A verified volunteer claims your bundle, picks it up from your address, and delivers it.
              </p>
            </button>
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="label">Your Name</label>
            <input
              className="input"
              placeholder="e.g. Ananya Sharma"
              value={donorName}
              onChange={(e) => setDonorName(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label">
              Contact Phone {deliveryMode === "VOLUNTEER_PICKUP" ? "*" : "(optional)"}
            </label>
            <input
              type="tel"
              className="input"
              placeholder="+91 98765 43210 (shown only to verified volunteers/shelters)"
              value={donorPhone}
              onChange={(e) => setDonorPhone(e.target.value)}
            />
          </div>
        </div>

        {deliveryMode === "VOLUNTEER_PICKUP" && (
          <div className="field">
            <label className="label">Pickup Street Address / Landmark *</label>
            <input
              className="input"
              placeholder="e.g. 24 Park Street, near Metro Gate 3 (visible only to verified volunteers)"
              value={pickupAddress}
              onChange={(e) => setPickupAddress(e.target.value)}
            />
          </div>
        )}

        <button type="submit" disabled={submitting} className="btn">
          <HandHeart size={16} />
          {submitting
            ? "Submitting Donation..."
            : deliveryMode === "SELF_DROP"
            ? "Register Self-Drop Donation"
            : "Request Volunteer Pickup"}
        </button>
      </form>

      {/* Active & Recent Donations Feed */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Community Donations &amp; Live Routing</h2>
        {donations.length === 0 ? (
          <p className="muted">No donations recorded yet — be the first to contribute tonight!</p>
        ) : (
          donations.slice(0, 12).map((d) => (
            <div key={d.donationId} className="card" style={{ background: "var(--surface-alt)" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <strong>{d.donationId}</strong>
                  <span className="badge badge-blanket">{d.category}</span>
                  <span
                    className={`badge ${
                      d.status === "CLOSED"
                        ? "badge-closed"
                        : d.status === "IN_TRANSIT"
                        ? "badge-transit"
                        : d.status === "CLAIMED"
                        ? "badge-claimed"
                        : d.status === "CANCELLED"
                        ? "badge-cancelled"
                        : "badge-open"
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
                <span className="muted" style={{ fontSize: "0.82rem" }}>
                  {formatTimeAgo(d.updatedAt || d.createdAt)}
                </span>
              </div>
              <p style={{ margin: "0.35rem 0" }}>
                <strong>{d.quantity}×</strong> {d.category}
                {d.itemDescription ? ` — ${d.itemDescription}` : ""} →{" "}
                <strong>{cleanResourceName(d.targetShelterName)}</strong> (
                {zoneLabel(d.targetZone, zones)}) ·{" "}
                <span className="muted">
                  {d.deliveryMode === "SELF_DROP" ? "Self-Drop" : "Volunteer Pickup"}
                  {d.volunteer ? ` · Volunteer: ${d.volunteer}` : ""}
                </span>
              </p>
              {d.needsChanged && (
                <p style={{ margin: "0.2rem 0", fontSize: "0.84rem", color: "#b45309" }}>
                  <AlertTriangle size={13} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
                  {d.needsChangeMessage} Volunteers can reroute mid-transit.
                </p>
              )}
              {d.stockApplied && (
                <p style={{ margin: "0.2rem 0 0", fontSize: "0.84rem", color: "#0f766e" }}>
                  Verified: +{d.stockApplied.added} added to{" "}
                  {cleanResourceName(d.stockApplied.resourceName)}.
                </p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
