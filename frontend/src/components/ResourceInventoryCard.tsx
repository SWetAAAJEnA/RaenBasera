"use client";

import { cleanResourceName, formatTimeAgo, isStale, ResourceItem, ZoneItem, zoneLabel } from "@/lib/api";

export default function ResourceInventoryCard({
  resource,
  zones,
  draftValue,
  highlighted = false,
  onDraftChange,
  onSave,
  onSaveJackets,
}: {
  resource: ResourceItem;
  zones: ZoneItem[];
  draftValue: string;
  highlighted?: boolean;
  onDraftChange: (value: string) => void;
  onSave: (resourceId: string, overrideValue?: number, customText?: string) => void;
  onSaveJackets?: (resourceId: string, newCount: number, customText: string) => void;
}) {
  const isBlanket = resource.resourceType === "BLANKET_HUB";
  const displayName = cleanResourceName(resource.name);

  return (
    <div
      className="card"
      style={{
        background: "var(--surface-alt)",
        marginBottom: 0,
        borderColor: highlighted ? "#0f766e" : undefined,
      }}
    >
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{displayName}</strong>
        <span className="muted">{zoneLabel(resource.zone, zones)}</span>
      </div>
      {cleanResourceName(resource.addressHint) && (
        <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.82rem" }}>
          {cleanResourceName(resource.addressHint)}
        </p>
      )}
      <p className="muted" style={{ margin: "0.35rem 0" }}>
        Free (incl. held): <strong>{resource.freeCount}</strong> | Held:{" "}
        <strong>{resource.heldCount}</strong> | Available:{" "}
        <strong>{resource.availableCount}</strong>
      </p>
      {isBlanket ? (
        <p className="muted" style={{ margin: "0.1rem 0 0.35rem", fontSize: "0.84rem" }}>
          Jackets / Sweaters: <strong>{resource.jacketsCount ?? 0}</strong> (Held:{" "}
          <strong>{resource.jacketsHeld ?? 0}</strong> · Free:{" "}
          <strong>{resource.jacketsAvailable ?? 0}</strong>)
        </p>
      ) : (
        <p className="muted" style={{ margin: "0.1rem 0 0.35rem", fontSize: "0.84rem" }}>
          Winter Essentials Received: <strong>{resource.essentialsCount ?? 0}</strong>
          {resource.latestEssentialsNote ? ` (${resource.latestEssentialsNote})` : ""}
        </p>
      )}
      <div className="row" style={{ marginBottom: "0.75rem" }}>
        <span className="muted">Last updated: {formatTimeAgo(resource.lastUpdated)}</span>
        {isStale(resource.lastUpdated) && <span className="badge badge-overdue">STALE COUNT</span>}
      </div>
      <div className="row">
        <input
          type="number"
          min={resource.heldCount}
          className="input"
          style={{ width: 95 }}
          value={draftValue}
          onChange={(e) => onDraftChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => onSave(resource.resourceId)}
          className="btn btn-secondary btn-sm"
        >
          Save Free Count
        </button>
        <button
          type="button"
          onClick={() =>
            onSave(
              resource.resourceId,
              resource.freeCount + 1,
              isBlanket
                ? `Added +1 blanket set at ${displayName}.`
                : `Checked out 1 guest — freed a bed at ${displayName}.`
            )
          }
          className="btn btn-success btn-sm"
        >
          {isBlanket ? "+1 Blanket Restock" : "+1 Bed Freed (Checkout)"}
        </button>
        <button
          type="button"
          disabled={resource.availableCount <= 0}
          onClick={() =>
            onSave(
              resource.resourceId,
              resource.freeCount - 1,
              isBlanket
                ? `Recorded 1 blanket handed out at ${displayName}.`
                : `Recorded 1 walk-in bed at ${displayName}.`
            )
          }
          className="btn btn-warn btn-sm"
        >
          {isBlanket ? "-1 Handed Out" : "-1 Walk-in"}
        </button>
      </div>
      {isBlanket && onSaveJackets && (
        <div className="row" style={{ marginTop: "0.45rem" }}>
          <button
            type="button"
            className="btn btn-success btn-sm"
            onClick={() =>
              onSaveJackets(
                resource.resourceId,
                (resource.jacketsCount || 0) + 1,
                `Added +1 jacket to ${displayName}.`
              )
            }
          >
            +1 Jacket Restock
          </button>
          <button
            type="button"
            className="btn btn-warn btn-sm"
            disabled={(resource.jacketsAvailable || 0) <= 0}
            onClick={() =>
              onSaveJackets(
                resource.resourceId,
                Math.max(0, (resource.jacketsCount || 0) - 1),
                `Recorded 1 jacket handed out at ${displayName}.`
              )
            }
          >
            -1 Jacket Out
          </button>
        </div>
      )}
    </div>
  );
}
