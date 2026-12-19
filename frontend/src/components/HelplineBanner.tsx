import { HeartPulse, LifeBuoy, PhoneCall, ShieldAlert } from "lucide-react";

const HELPLINES = [
  {
    title: "Website & Shelter Connect Desk",
    number: "1800-11-2470",
    href: "tel:1800112470",
    note: "24×7 toll-free guidance if you have trouble reporting or need direct shelter connection",
    tone: "teal",
  },
  {
    title: "Medical / Ambulance Emergency",
    number: "112 / 108",
    href: "tel:112",
    note: "Unconscious person, injury, chest pain, hypothermia, or urgent medical care",
    tone: "red",
  },
  {
    title: "Childline Support",
    number: "1098",
    href: "tel:1098",
    note: "Unaccompanied child or minor found alone outdoors",
    tone: "amber",
  },
  {
    title: "Municipal Night Shelter Control",
    number: "1916",
    href: "tel:1916",
    note: "City night-shelter helpline for group transfers & municipal coordination",
    tone: "slate",
  },
] as const;

export default function HelplineBanner({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="helpline-strip" id="helpline">
        <div className="helpline-strip-head">
          <LifeBuoy size={17} color="#0f766e" />
          <strong>Need help reporting or reaching a shelter?</strong>
        </div>
        <div className="helpline-strip-links">
          <a href="tel:1800112470" className="helpline-pill helpline-pill-primary">
            <PhoneCall size={14} /> Shelter Help: 1800-11-2470
          </a>
          <a href="tel:112" className="helpline-pill helpline-pill-danger">
            <HeartPulse size={14} /> Medical: 112 / 108
          </a>
          <a href="tel:1098" className="helpline-pill helpline-pill-warn">
            <ShieldAlert size={14} /> Childline: 1098
          </a>
        </div>
      </div>
    );
  }

  return (
    <section className="card" id="helpline" aria-label="Common helpline numbers">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
        <div className="row">
          <LifeBuoy size={20} color="#0f766e" />
          <h2 style={{ margin: 0 }}>Common Helplines &amp; Shelter Support</h2>
        </div>
        <span className="muted">Tap any number on mobile to call directly</span>
      </div>

      <div className="helpline-grid">
        {HELPLINES.map((h) => (
          <a key={h.title} href={h.href} className={`helpline-card helpline-${h.tone}`}>
            <div className="helpline-card-top">
              <span className="helpline-title">{h.title}</span>
              <PhoneCall size={16} />
            </div>
            <div className="helpline-number">{h.number}</div>
            <p className="helpline-note">{h.note}</p>
          </a>
        ))}
      </div>
    </section>
  );
}
