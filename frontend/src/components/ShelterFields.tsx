"use client";

import { useEffect, useState } from "react";
import { apiFetch, PRESET_ZONES, ZoneItem } from "@/lib/api";

export default function ShelterFields({
  zone,
  setZone,
  newZone,
  setNewZone,
  addressHint,
  setAddressHint,
  initialBeds,
  setInitialBeds,
  initialBlankets,
  setInitialBlankets,
  bedsLabel = "Starting Free Beds",
}: {
  zone: string;
  setZone: (v: string) => void;
  newZone: string;
  setNewZone: (v: string) => void;
  addressHint: string;
  setAddressHint: (v: string) => void;
  initialBeds: number;
  setInitialBeds: (v: number) => void;
  initialBlankets?: number;
  setInitialBlankets?: (v: number) => void;
  bedsLabel?: string;
}) {
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);

  useEffect(() => {
    apiFetch<{ zones?: ZoneItem[] }>("/resources")
      .then((d) => {
        if (d.zones?.length) setZones(d.zones);
      })
      .catch(() => {});
  }, []);

  return (
    <>
      <div className="field">
        <label className="label">Zone / Area</label>
        <select
          className="select"
          value={zone}
          onChange={(e) => setZone(e.target.value)}
        >
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.label}
            </option>
          ))}
          <option value="__NEW__">+ Add New Zone / Area...</option>
        </select>
      </div>

      {zone === "__NEW__" && (
        <div className="field">
          <label className="label">New Zone / Area Name *</label>
          <input
            className="input"
            placeholder="e.g. College Square"
            value={newZone}
            onChange={(e) => setNewZone(e.target.value)}
            required
          />
        </div>
      )}

      <div className="field">
        <label className="label">Shelter Landmark / Address (optional)</label>
        <input
          className="input"
          placeholder="e.g. Near College Square Gate 1"
          value={addressHint}
          onChange={(e) => setAddressHint(e.target.value)}
        />
      </div>

      <div className={setInitialBlankets ? "grid-2" : ""}>
        <div className="field">
          <label className="label">{bedsLabel}</label>
          <input
            type="number"
            min={0}
            max={200}
            className="input"
            value={initialBeds}
            onChange={(e) => setInitialBeds(Math.max(0, Number(e.target.value) || 0))}
          />
        </div>
        {setInitialBlankets && initialBlankets !== undefined && (
          <div className="field">
            <label className="label">Starting Free Blankets</label>
            <input
              type="number"
              min={0}
              max={500}
              className="input"
              value={initialBlankets}
              onChange={(e) => setInitialBlankets(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        )}
      </div>
    </>
  );
}
