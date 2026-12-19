"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Award, LogOut, Menu, User, X } from "lucide-react";
import { AuthSession, clearSession, getStoredSession, subscribeAuthChange } from "@/lib/auth";

const NAV_ITEMS = [
  { href: "/intake", label: "Report" },
  { href: "/donate", label: "Donate" },
  { href: "/volunteer", label: "Volunteer" },
  { href: "/shelter", label: "Shelter" },
  { href: "/track", label: "Track Case" },
  { href: "/coordinator", label: "Coordinator" },
  { href: "/#faq", label: "Help & FAQ" },
];

export default function Navbar() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    setSession(getStoredSession());
    return subscribeAuthChange(() => setSession(getStoredSession()));
  }, []);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M3.5 11.2L12 4.2L20.5 11.2"
                stroke="#FDE68A"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M6.2 10.6V19.2C6.2 19.75 6.65 20.2 7.2 20.2H16.8C17.35 20.2 17.8 19.75 17.8 19.2V10.6"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M12 12.2C10.5 13.7 10.5 15.8 12 17.1C13.5 15.8 13.5 13.7 12 12.2Z"
                fill="#FBBF24"
              />
            </svg>
          </span>
          <span className="brand-text">
            RaenBasera
            <span className="brand-tag">Winter Relief</span>
          </span>
        </Link>

        <button
          type="button"
          className="nav-toggle"
          aria-expanded={menuOpen}
          aria-label="Toggle navigation menu"
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <nav
          className={`nav-links${menuOpen ? " nav-links-open" : ""}`}
          aria-label="Main navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-pill${active ? " nav-pill-active" : ""}`}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}

          {session ? (
            <>
              <Link
                href="/account"
                className={`nav-pill${pathname === "/account" ? " nav-pill-active" : ""}`}
                onClick={() => setMenuOpen(false)}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                  <Award size={15} /> {session.user.displayName} ({session.user.role})
                </span>
              </Link>
              <button
                type="button"
                className="nav-pill"
                style={{ cursor: "pointer" }}
                onClick={() => {
                  clearSession();
                  setMenuOpen(false);
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                  <LogOut size={15} /> Logout
                </span>
              </button>
            </>
          ) : (
            <Link
              href="/account"
              className={`nav-pill${pathname === "/account" ? " nav-pill-active" : ""}`}
              onClick={() => setMenuOpen(false)}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                <User size={15} /> Sign In
              </span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
