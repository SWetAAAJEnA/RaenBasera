export const API_URL =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001").replace(/\/+$/, "");

export const PRESET_ZONES = [
  { id: "NORTH_STATION", label: "North Station" },
  { id: "CENTRAL_MARKET", label: "Central Market" },
  { id: "RIVERFRONT_GHAT", label: "Riverfront Ghat" },
  { id: "OLD_BUS_STAND", label: "Old Bus Stand" },
] as const;

export interface ZoneItem {
  id: string;
  label: string;
}

export interface ResourceNeeds {
  beds: number;
  blankets: number;
  jackets: number;
  essentials: number;
}

export interface ResourceItem {
  resourceId: string;
  resourceType: "SHELTER" | "BLANKET_HUB";
  name: string;
  zone: string;
  zoneLabel?: string;
  freeCount: number;
  heldCount: number;
  availableCount: number;
  jacketsCount?: number;
  jacketsHeld?: number;
  jacketsAvailable?: number;
  essentialsCount?: number;
  latestEssentialsNote?: string;
  needs?: ResourceNeeds;
  lastUpdated: string;
  addressHint?: string;
}

export interface DonationAlternateShelter {
  resourceId: string;
  name: string;
  zone: string;
  zoneLabel?: string;
  need: number;
}

export interface DonationRedirectEvent {
  fromShelterId: string;
  fromShelterName: string;
  toShelterId: string;
  toShelterName: string;
  by: string;
  reason: string;
  at: string;
}

export interface DonationItem {
  donationId: string;
  version: number;
  category: "BEDS" | "BLANKETS" | "JACKETS" | "ESSENTIALS";
  itemDescription?: string;
  quantity: number;
  deliveryMode: "SELF_DROP" | "VOLUNTEER_PICKUP";
  status: "OPEN" | "CLAIMED" | "IN_TRANSIT" | "AWAITING_RECEIPT" | "CLOSED" | "CANCELLED";
  targetShelterId: string;
  targetShelterName: string;
  targetZone: string;
  targetZoneLabel?: string;
  expectedNeedAtTarget: number;
  targetLiveNeed: number;
  needsChanged: boolean;
  needsChangeMessage?: string;
  alternateShelters?: DonationAlternateShelter[];
  pickupAddress?: string;
  donorUsername?: string | null;
  donorDisplayName?: string | null;
  donorPhone?: string | null;
  donorToken?: string | null;
  volunteer?: string | null;
  volunteerUsername?: string | null;
  redirectHistory?: DonationRedirectEvent[];
  receiptNote?: string | null;
  stockApplied?: {
    resourceId: string;
    resourceName: string;
    field: string;
    added: number;
  } | null;
  createdAt?: string;
  updatedAt?: string;
  pickedUpAt?: string | null;
  closedAt?: string | null;
}

export interface CaseItem {
  caseId: string;
  requestId?: string;
  type: "BLANKET" | "JACKET" | "TRANSFER";
  status:
    | "WAITING"
    | "AWAITING_SHELTER"
    | "OPEN"
    | "CLAIMED"
    | "IN_TRANSIT"
    | "CLOSED"
    | "CANCELLED"
    | "REFERRED";
  version: number;
  zone: string;
  landmark: string;
  quantity: number;
  consent: boolean;
  resourceId?: string | null;
  resourceName?: string | null;
  excludedShelters?: string[];
  volunteer?: string | null;
  followUpFlag: boolean;
  moreThanFive?: boolean;
  estimatedTotal?: number | null;
  parentCaseId?: string | null;
  verifiedBulk?: boolean;
  bulkFollowupCreated?: boolean;
  codeAttempts: number;
  codeLocked: boolean;
  referralTarget?: string | null;
  referralReason?: string | null;
  cancelReason?: string | null;
  closureNote?: string | null;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  awaitingShelterSince?: string | null;
  inTransitSince?: string | null;
  overdueShelter?: boolean;
  overdueTransit?: boolean;
  deliveryCode?: string | null;
  reporterToken?: string | null;
  reporterPhone?: string | null;
  reporterDisplayName?: string | null;
}

interface ApiFetchOptions {
  method?: string;
  body?: unknown;
  passcode?: string;
  reporterToken?: string;
  donorToken?: string;
  authToken?: string;
  coordinatorPasscode?: string;
}

const memoryCache = new Map<string, unknown>();
const inflightGets = new Map<string, Promise<unknown>>();

function cacheKeyFor(path: string, options: ApiFetchOptions = {}): string {
  const scope = [
    options.authToken ? `a:${options.authToken.slice(-8)}` : "",
    options.passcode ? `p:${options.passcode.slice(-4)}` : "",
    options.coordinatorPasscode ? `c:${options.coordinatorPasscode.slice(-4)}` : "",
  ]
    .filter(Boolean)
    .join("|");
  return `${path}::${scope || "pub"}`;
}

export function readCachedApi<T>(path: string, options: ApiFetchOptions = {}): T | null {
  const key = cacheKeyFor(path, options);
  if (memoryCache.has(key)) return memoryCache.get(key) as T;
  if (typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(`rb_api_cache:${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as T;
        memoryCache.set(key, parsed);
        return parsed;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

export function clearApiCache(): void {
  memoryCache.clear();
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith("rb_api_cache:")) toRemove.push(k);
      }
      toRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const isGet = method === "GET";
  const key = cacheKeyFor(path, options);

  if (isGet && inflightGets.has(key)) {
    return inflightGets.get(key) as Promise<T>;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.passcode) headers["x-role-passcode"] = options.passcode;
  if (options.reporterToken) headers["x-reporter-token"] = options.reporterToken;
  if (options.donorToken) headers["x-donor-token"] = options.donorToken;
  if (options.authToken) headers["x-auth-token"] = options.authToken;
  if (options.coordinatorPasscode) headers["x-coordinator-passcode"] = options.coordinatorPasscode;

  const exec = (async (): Promise<T> => {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`) as Error & {
        status?: number;
        data?: unknown;
      };
      err.status = res.status;
      err.data = data;
      throw err;
    }

    if (isGet) {
      memoryCache.set(key, data);
      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem(`rb_api_cache:${key}`, JSON.stringify(data));
        } catch {
          // Ignore quota errors
        }
      }
    } else {
      clearApiCache();
    }
    return data as T;
  })();

  if (isGet) {
    inflightGets.set(key, exec);
    exec.finally(() => inflightGets.delete(key));
  }
  return exec;
}

export function zoneLabel(zoneId: string, zones?: ZoneItem[]): string {
  const fromDynamic = zones?.find((z) => z.id === zoneId)?.label;
  if (fromDynamic) return fromDynamic;
  const fromPreset = PRESET_ZONES.find((z) => z.id === zoneId)?.label;
  if (fromPreset) return fromPreset;
  return zoneId
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function cleanResourceName(name?: string | null): string {
  if (!name) return "";
  return name.replace(/\s*\((?:Fake\s*)?Demo(?:\s*Data)?\)\s*/gi, "").trim();
}

export function mapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export interface ImpactResponse {
  summary: {
    closedCases: number;
    activeCases: number;
    closedDonations: number;
    activeDonations: number;
    blanketsDelivered: number;
    jacketsDelivered: number;
    bedsAndTransfers: number;
    essentialsDelivered: number;
  };
  topContributors: {
    displayName: string;
    role: string;
    closedCount: number;
    donatedCount: number;
    topBadge: string;
  }[];
}

export function isStale(iso?: string | null, thresholdMinutes = 30): boolean {
  if (!iso) return true;
  const ageMs = Date.now() - new Date(iso).getTime();
  return ageMs >= thresholdMinutes * 60_000;
}

export function formatTimeAgo(iso?: string | null): string {
  if (!iso) return "unknown";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}
