import Link from "next/link";
import {
  Mic,
  HandHeart,
  Building2,
  SearchCheck,
  Gift,
  ArrowRight,
  ShieldAlert,
} from "lucide-react";
import LiveStatsStrip from "@/components/LiveStatsStrip";
import ActiveZonesCard from "@/components/ActiveZonesCard";
import ImpactWall from "@/components/ImpactWall";
import HelplineBanner from "@/components/HelplineBanner";
import FaqAccordion from "@/components/FaqAccordion";

export default function HomePage() {
  return (
    <div>
      {/* Hero Section */}
      <section className="hero">
        <div className="hero-eyebrow">
          <ShieldAlert size={14} />
          Winter Night Relief · Voice-to-Dispatch Coordination
        </div>
        <h1 className="hero-title">
          Turn a cold-night voice note into{" "}
          <span className="hero-accent">verified shelter or blanket relief.</span>
        </h1>
        <p className="hero-subtitle">
          RaenBasera coordinates street volunteers and night shelters in real time—turning Hindi or
          Hinglish reports into human-confirmed cases with atomic bed & blanket holds, emergency triage
          for <strong>112 / 108 / 1098</strong>, and verified delivery closure.
        </p>
      </section>

      <LiveStatsStrip />

      {/* Role Chooser */}
      <div className="section-heading">
        <h2>What would you like to do?</h2>
        <span className="muted">Choose your role to get started</span>
      </div>

      <section className="role-grid" aria-label="Choose your workflow">
        <Link href="/intake" className="role-card">
          <div>
            <div className="role-card-icon icon-amber">
              <Mic size={22} />
            </div>
            <h3>Report Someone in Need</h3>
            <p>
              Speak a Hindi or Hinglish voice note (or use the quick form), run safety triage, and
              confirm fields.
            </p>
          </div>
          <span className="role-cta">
            Start Intake <ArrowRight size={16} />
          </span>
        </Link>

        <Link href="/volunteer" className="role-card">
          <div>
            <div className="role-card-icon icon-teal">
              <HandHeart size={22} />
            </div>
            <h3>Volunteer Dispatch</h3>
            <p>
              Claim open blanket runs or accepted shelter transfers, mark pickup in transit, verify bulk
              needs on-site, and close deliveries.
            </p>
          </div>
          <span className="role-cta">
            Open Volunteer Queue <ArrowRight size={16} />
          </span>
        </Link>

        <Link href="/shelter" className="role-card">
          <div>
            <div className="role-card-icon icon-emerald">
              <Building2 size={22} />
            </div>
            <h3>Shelter & Stock Desk</h3>
            <p>
              Accept or decline incoming bed holds, manage live bed and blanket counts, and confirm
              shelter arrivals.
            </p>
          </div>
          <span className="role-cta">
            Open Shelter Desk <ArrowRight size={16} />
          </span>
        </Link>

        <Link href="/track" className="role-card">
          <div>
            <div className="role-card-icon icon-indigo">
              <SearchCheck size={22} />
            </div>
            <h3>Track Your Case</h3>
            <p>
              Check whether a reported case is still open, in transit, or closed—and retrieve your
              private 4-digit blanket delivery code.
            </p>
          </div>
          <span className="role-cta">
            Check Case Status <ArrowRight size={16} />
          </span>
        </Link>

        <Link href="/donate" className="role-card">
          <div>
            <div className="role-card-icon icon-amber">
              <Gift size={22} />
            </div>
            <h3>Donate Winter Essentials</h3>
            <p>
              Contribute beds, blankets, jackets/sweaters, or room heaters—self-drop at a shelter or
              request volunteer pickup, and earn donor badges.
            </p>
          </div>
          <span className="role-cta">
            Donate &amp; View Shelter Needs <ArrowRight size={16} />
          </span>
        </Link>
      </section>

      {/* Zones & City Impact */}
      <ActiveZonesCard />
      <ImpactWall />

      <HelplineBanner />
      <FaqAccordion />
    </div>
  );
}
