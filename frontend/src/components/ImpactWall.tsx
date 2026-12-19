"use client";

import { useEffect, useState } from "react";
import { Award, HeartHandshake } from "lucide-react";
import { apiFetch, ImpactResponse, readCachedApi } from "@/lib/api";

export default function ImpactWall() {
  const [data, setData] = useState<ImpactResponse | null>(null);

  useEffect(() => {
    let active = true;
    const cached = readCachedApi<ImpactResponse>("/impact");
    if (cached) setData(cached);
    const load = () => {
      apiFetch<ImpactResponse>("/impact")
        .then((res) => {
          if (active) setData(res);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (!data) return null;

  const { summary, topContributors } = data;

  return (
    <section className="card" aria-label="City impact summary and top contributors">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
        <div className="row">
          <HeartHandshake size={20} color="#0f766e" />
          <h2 style={{ margin: 0 }}>City Impact &amp; Top Contributors</h2>
        </div>
        <span className="muted" style={{ fontSize: "0.84rem" }}>
          Verified closures &amp; shelter-confirmed donations
        </span>
      </div>

      <div className="stats-grid" style={{ marginBottom: topContributors.length > 0 ? "1rem" : 0 }}>
        <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
          <span className="stat-label">Relief Cases Closed</span>
          <span className="stat-value">{summary.closedCases}</span>
          <span className="stat-sub">{summary.activeCases} currently active</span>
        </div>
        <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
          <span className="stat-label">Donations Verified</span>
          <span className="stat-value">{summary.closedDonations}</span>
          <span className="stat-sub">{summary.activeDonations} in progress</span>
        </div>
        <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
          <span className="stat-label">Blankets &amp; Jackets</span>
          <span className="stat-value">
            {summary.blanketsDelivered + summary.jacketsDelivered}
          </span>
          <span className="stat-sub">
            {summary.blanketsDelivered} blankets · {summary.jacketsDelivered} jackets
          </span>
        </div>
        <div className="stat-tile" style={{ background: "var(--surface-alt)" }}>
          <span className="stat-label">Beds &amp; Essentials</span>
          <span className="stat-value">
            {summary.bedsAndTransfers + summary.essentialsDelivered}
          </span>
          <span className="stat-sub">
            {summary.bedsAndTransfers} shelter beds · {summary.essentialsDelivered} essentials
          </span>
        </div>
      </div>

      {topContributors.length > 0 && (
        <div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>Top Verified Contributors</h3>
          <div className="grid-2">
            {topContributors.map((c, idx) => (
              <div
                key={`${c.displayName}-${idx}`}
                className="card"
                style={{ background: "var(--surface-alt)", marginBottom: 0, padding: "0.75rem 0.9rem" }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div className="row">
                    <strong>#{idx + 1} {c.displayName}</strong>
                    <span className="badge badge-OPEN">{c.role.toUpperCase()}</span>
                  </div>
                  {c.topBadge && (
                    <span className="badge badge-CLOSED">
                      <Award size={12} style={{ verticalAlign: "middle", marginRight: 3 }} />
                      {c.topBadge}
                    </span>
                  )}
                </div>
                <p className="muted" style={{ margin: "0.3rem 0 0", fontSize: "0.83rem" }}>
                  {c.closedCount} verified {c.closedCount === 1 ? "contribution" : "contributions"}
                  {c.donatedCount > 0 ? ` (${c.donatedCount} donated)` : ""}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
