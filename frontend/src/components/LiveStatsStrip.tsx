"use client";

import { useEffect, useState } from "react";
import { apiFetch, readCachedApi, ResourceItem, PRESET_ZONES, ZoneItem } from "@/lib/api";

export default function LiveStatsStrip() {
  const [stats, setStats] = useState<{
    bedsAvailable: number;
    bedsHeld: number;
    blanketsAvailable: number;
    jacketsAvailable: number;
    essentialsTotal: number;
    hubCount: number;
    zoneCount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const applyResources = (data: { resources: ResourceItem[]; zones?: ZoneItem[] }) => {
      const all = data.resources || [];
      const shelters = all.filter((r) => r.resourceType === "SHELTER");
      const hubs = all.filter((r) => r.resourceType === "BLANKET_HUB");
      setStats({
        bedsAvailable: shelters.reduce((sum, r) => sum + Number(r.availableCount || 0), 0),
        bedsHeld: shelters.reduce((sum, r) => sum + Number(r.heldCount || 0), 0),
        blanketsAvailable: hubs.reduce((sum, r) => sum + Number(r.availableCount || 0), 0),
        jacketsAvailable: hubs.reduce((sum, r) => sum + Number(r.jacketsAvailable || 0), 0),
        essentialsTotal: shelters.reduce((sum, r) => sum + Number(r.essentialsCount || 0), 0),
        hubCount: all.length,
        zoneCount: data.zones?.length || PRESET_ZONES.length,
      });
    };
    const cached = readCachedApi<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources");
    if (cached) applyResources(cached);
    apiFetch<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources")
      .then((data) => {
        if (active) applyResources(data);
      })
      .catch(() => {
        // Keep cached or silent placeholder on transient error
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="stats-grid" aria-label="Live network availability">
      <div className="stat-tile">
        <span className="stat-label">Beds Available Now</span>
        <span className="stat-value">{stats ? stats.bedsAvailable : "—"}</span>
        <span className="stat-sub">
          {stats ? `${stats.bedsHeld} currently held` : "Loading live availability..."}
        </span>
      </div>

      <div className="stat-tile">
        <span className="stat-label">Blankets &amp; Jackets</span>
        <span className="stat-value">
          {stats ? stats.blanketsAvailable + stats.jacketsAvailable : "—"}
        </span>
        <span className="stat-sub">
          {stats
            ? `${stats.blanketsAvailable} blankets · ${stats.jacketsAvailable} jackets ready`
            : "Across zone distribution hubs"}
        </span>
      </div>

      <div className="stat-tile">
        <span className="stat-label">Shelters &amp; Hubs</span>
        <span className="stat-value">{stats ? stats.hubCount : "—"}</span>
        <span className="stat-sub">
          {stats
            ? `${stats.essentialsTotal} winter essentials stocked`
            : "Partner shelter & hub locations"}
        </span>
      </div>

      <div className="stat-tile">
        <span className="stat-label">Active Relief Zones</span>
        <span className="stat-value">{stats ? stats.zoneCount : PRESET_ZONES.length}</span>
        <span className="stat-sub">Real-time bed, blanket &amp; jacket tracking</span>
      </div>
    </section>
  );
}
