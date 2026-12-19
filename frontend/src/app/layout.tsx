import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import Navbar from "@/components/Navbar";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["500", "700"],
});

export const metadata: Metadata = {
  title: "RaenBasera | Winter Outreach & Shelter Dispatch",
  description:
    "Turn Hindi or Hinglish voice notes into human-confirmed, atomically tracked winter blanket runs and shelter transfers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${mono.variable}`}>
      <body>
        <div className="ambient-bg" aria-hidden="true" />
        <Navbar />
        <main className="container">{children}</main>
        <footer className="site-footer">
          <div className="footer-inner">
            <span>
              <strong>RaenBasera</strong> · Winter Outreach & Shelter Coordination
            </span>
            <span className="muted">
              Helplines: Shelter Support <strong>1800-11-2470</strong> · Medical{" "}
              <strong>112 / 108</strong> · Childline <strong>1098</strong>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
