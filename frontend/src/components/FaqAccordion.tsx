"use client";

import { useState } from "react";
import { ChevronDown, HelpCircle } from "lucide-react";

const FAQS = [
  {
    q: "I am having trouble using the website or voice recorder—how can I report?",
    a: "Call the toll-free RaenBasera Assistance & Shelter Connect Desk at 1800-11-2470 anytime for guided help, or skip the voice recorder and fill out the short manual form on the Report page (zone, nearest landmark, and blanket, jacket/sweater, or shelter request).",
  },
  {
    q: "Do I need an account or login to report someone or donate?",
    a: "No. Anyone can report a case or donate winter essentials immediately without logging in. If you create an optional account and add your phone number, you can track your reports and donations across devices, earn milestone certificates, and let responding volunteers call you when needed.",
  },
  {
    q: "Can I donate blankets, jackets/sweaters, beds, or room heaters?",
    a: "Yes. Visit the Donate page to check what each shelter currently needs and pledge beds/cots, blankets, jackets/sweaters, or winter essentials like room heaters and sleeping mats. You can drop items off yourself at the shelter desk or request a volunteer pickup.",
  },
  {
    q: "What happens if two volunteers claim the same pickup or a shelter's needs change mid-route?",
    a: "Only one volunteer can claim a pickup bundle at a time—if two try together, the second gets a conflict notice and refreshes. Shelters also update their live needs from the Shelter Desk; if a destination shelter's need drops while a bundle is on the way, the volunteer receives a mid-route alert with suggested alternate shelters.",
  },
  {
    q: "How do shelter counts update when donations are delivered, and how do Donor Badges work?",
    a: "When your self-drop or volunteer-picked bundle reaches the destination shelter and the shelter confirms receipt, the shelter and its zone blanket/jacket desk stock updates automatically. Only confirmed deliveries count toward Verified Donation Milestones (First Gift, Warmth Donor, Winter Patron, Community Pillar) and your printable Certificate.",
  },
  {
    q: "When should I call 112 / 108 or 1098 instead of waiting for dispatch?",
    a: "If someone is unconscious, injured, bleeding, struggling to breathe, or critically ill, call 112 / 108 immediately. If a child is alone without a guardian, call Childline 1098 / 112 immediately. Our safety gate automatically flags these cases as REFERRED.",
  },
  {
    q: "How will the volunteer reach the spot or contact me?",
    a: "Volunteers see your preset zone, exact landmark, and notes (plus pickup address for donation pickups). When you submit while signed in with a phone number or enter one on the form, verified volunteers and shelters see a direct call link so they can coordinate with you.",
  },
  {
    q: "Why does a blanket or jacket request hold 1–5 items first when a group needs more?",
    a: "Reserving 1–5 items first prevents unverified or duplicate reports from locking an entire hub's inventory. Check 'More than 5 needed', and once a volunteer reaches the spot and verifies the group size, they dispatch the remaining batch.",
  },
  {
    q: "What is the 4-digit delivery code and who should see it?",
    a: "Every blanket or jacket run generates a private 4-digit delivery code visible only to the reporter (on their private link or signed-in Track Case page). Volunteers cannot see it. Share it verbally only when the volunteer physically hands over the items.",
  },
  {
    q: "How do I check the live status of my reported cases or winter donations?",
    a: "Go to Track Case to view your reported cases and winter donations in real time (OPEN, CLAIMED, IN_TRANSIT, AWAITING_RECEIPT, CLOSED), or open your saved Private Case Link anytime.",
  },
  {
    q: "How do new volunteers and shelter staff join and manage shelters?",
    a: "Enter an invite code during signup for instant approval, or leave it blank to apply for City Coordinator review. When a new shelter signs up, it creates its own shelter and companion blanket/jacket desk (visible in its own scoped Shelter Desk and on the Coordinator overview).",
  },
];

export default function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section className="card" id="faq" aria-label="Frequently Asked Questions">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.85rem" }}>
        <div className="row">
          <HelpCircle size={20} color="#0f766e" />
          <h2 style={{ margin: 0 }}>Frequently Asked Questions</h2>
        </div>
        <span className="muted">Click any question to view the answer</span>
      </div>

      <div className="faq-list">
        {FAQS.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div key={item.q} className={`faq-item${isOpen ? " faq-item-open" : ""}`}>
              <button
                type="button"
                className="faq-trigger"
                aria-expanded={isOpen}
                onClick={() => setOpenIndex((cur) => (cur === idx ? null : idx))}
              >
                <span>{item.q}</span>
                <ChevronDown size={18} className={`faq-chevron${isOpen ? " faq-chevron-open" : ""}`} />
              </button>
              {isOpen && <div className="faq-answer">{item.a}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
