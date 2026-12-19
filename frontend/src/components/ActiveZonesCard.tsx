"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { apiFetch, PRESET_ZONES, readCachedApi, ZoneItem } from "@/lib/api";

export default function ActiveZonesCard() {
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);

  useEffect(() => {
    let active = true;
    const cached = readCachedApi<{ zones?: ZoneItem[] }>("/resources");
    if (cached?.zones?.length) setZones(cached.zones);
    apiFetch<{ zones?: ZoneItem[] }>("/resources")
      .then((d) => {
        if (active && d.zones?.length) setZones(d.zones);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
        <div className="row">
          <MapPin size={17} color="#0f766e" />
          <strong>Active Preset Zones</strong>
        </div>
        <span className="muted">{zones.length} coordinated relief zones</span>
      </div>
      <div className="row">
        {zones.map((z) => (
          <span key={z.id} className="zone-chip">
            {z.label} <span className="muted">({z.id})</span>
          </span>
        ))}
      </div>
    </div>
  );
}
