export interface Milestone {
  id: string;
  title: string;
  threshold: number;
  tier: string;
  unlocked: boolean;
}

export interface AuthUser {
  username: string;
  displayName: string;
  role: "reporter" | "volunteer" | "shelter";
  phone?: string;
  accountStatus?: "APPROVED" | "PENDING" | "REJECTED";
  affiliation?: string;
  shelterName?: string;
  zone?: string;
  zoneLabel?: string;
  addressHint?: string;
  shelterResourceId?: string | null;
  blanketHubResourceId?: string | null;
  inviteCodeUsed?: string | null;
  decisionNote?: string | null;
  closedCount: number;
  milestones: Milestone[];
  donatedCount?: number;
  donationMilestones?: Milestone[];
  createdAt?: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

const STORAGE_KEY = "rb_auth_session";
const AUTH_EVENT = "rb-auth-change";

export function getStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.token || !parsed?.user?.username) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event(AUTH_EVENT));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem("rb_vol_passcode");
  sessionStorage.removeItem("rb_shelter_passcode");
  window.dispatchEvent(new Event(AUTH_EVENT));
}

export function subscribeAuthChange(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => cb();
  window.addEventListener(AUTH_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(AUTH_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}
