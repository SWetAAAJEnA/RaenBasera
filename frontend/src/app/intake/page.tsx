"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, Square, AlertTriangle, CheckCircle2, Sparkles, Share2 } from "lucide-react";
import { apiFetch, CaseItem, cleanResourceName, PRESET_ZONES, readCachedApi, ResourceItem, whatsappShareUrl, ZoneItem, zoneLabel } from "@/lib/api";
import { AuthSession, getStoredSession, subscribeAuthChange } from "@/lib/auth";
import HelplineBanner from "@/components/HelplineBanner";

interface AnalyzeResponse {
  aiFailed: boolean;
  error?: string;
  transcript?: string;
  draft: {
    type: "BLANKET" | "JACKET" | "TRANSFER";
    zone: string;
    landmark: string;
    quantity: number;
    moreThanFive?: boolean;
    consent: boolean;
    medicalEmergency: boolean;
    childAlone: boolean;
    notes: string;
  };
}

const SAMPLE_CLIPS = [
  {
    label: "Hinglish Shelter Request",
    text: "North Station ke gate 2 ke bahar ek buzurg thand me so rahe hain, unhe raen basera shelter me bed chahiye aur wo chalne ko taiyar hain.",
  },
  {
    label: "Hinglish Blanket Request",
    text: "Central Market clock tower ke paas do log bina kambal ke hain, 2 blanket bhej dijiye.",
  },
  {
    label: "Hinglish Jacket / Sweater",
    text: "North Station gate 1 ke paas 3 logon ko thand lag rahi hai, garam jacket aur sweater bhej dijiye.",
  },
  {
    label: "Hinglish Medical Emergency",
    text: "Old Bus Stand bay 9 ke paas ek aadmi behosh pada hai aur saans lene me dikkat hai, turant madad chahiye.",
  },
  {
    label: "Hinglish Child Alone",
    text: "Riverfront Ghat ke paas ek 10 saal ka akela baccha thand me baitha hai, koi parent nahi hai.",
  },
];

export default function IntakePage() {
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [transcript, setTranscript] = useState("");
  const [sampleText, setSampleText] = useState("");
  const [aiBanner, setAiBanner] = useState<{ kind: "info" | "warn"; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Human-confirmed form fields
  const [caseType, setCaseType] = useState<"BLANKET" | "JACKET" | "TRANSFER">("BLANKET");
  const [zone, setZone] = useState<string>("NORTH_STATION");
  const [landmark, setLandmark] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [moreThanFive, setMoreThanFive] = useState(false);
  const [estimatedTotal, setEstimatedTotal] = useState(20);
  const [consent, setConsent] = useState(false);
  const [medicalEmergency, setMedicalEmergency] = useState(false);
  const [childAlone, setChildAlone] = useState(false);
  const [notes, setNotes] = useState("");
  const [reporterPhone, setReporterPhone] = useState("");
  const [confirmedFields, setConfirmedFields] = useState(false);

  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [zones, setZones] = useState<ZoneItem[]>([...PRESET_ZONES]);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [createdCase, setCreatedCase] = useState<CaseItem | null>(null);
  const [requestId, setRequestId] = useState<string>(() => crypto.randomUUID());

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const interval = setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    const initial = getStoredSession();
    setSession(initial);
    if (initial?.user?.phone) setReporterPhone(initial.user.phone);
    const unsub = subscribeAuthChange(() => {
      const next = getStoredSession();
      setSession(next);
      if (next?.user?.phone) {
        setReporterPhone((prev) => prev || next.user.phone || "");
      }
    });
    const cachedRes = readCachedApi<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources");
    if (cachedRes?.resources?.length) {
      setResources(cachedRes.resources);
      if (cachedRes.zones?.length) setZones(cachedRes.zones);
    }
    apiFetch<{ resources: ResourceItem[]; zones?: ZoneItem[] }>("/resources")
      .then((d) => {
        setResources(d.resources || []);
        if (d.zones?.length) setZones(d.zones);
      })
      .catch(() => {});
    return unsub;
  }, []);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  // Check duplicate open cases whenever zone or landmark changes
  useEffect(() => {
    const trimmed = landmark.trim();
    if (!trimmed || !zone) {
      setDuplicateIds([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ duplicateCaseIds: string[] }>(
          `/cases/duplicates?zone=${encodeURIComponent(zone)}&landmark=${encodeURIComponent(trimmed)}`
        );
        setDuplicateIds(res.duplicateCaseIds || []);
      } catch {
        // Ignore transient lookup error
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [zone, landmark]);

  function applyDraft(res: AnalyzeResponse) {
    if (res.transcript) setTranscript(res.transcript);
    const d = res.draft;
    if (d) {
      setCaseType(d.type === "TRANSFER" || d.type === "JACKET" ? d.type : "BLANKET");
      if (d.zone) setZone(d.zone);
      if (d.landmark) setLandmark(d.landmark);
      setQuantity(d.type === "TRANSFER" ? 1 : Math.max(1, Math.min(5, d.quantity || 1)));
      setMoreThanFive(d.type !== "TRANSFER" && Boolean(d.moreThanFive));
      setConsent(Boolean(d.consent));
      setMedicalEmergency(Boolean(d.medicalEmergency));
      setChildAlone(Boolean(d.childAlone));
      if (d.notes) setNotes(d.notes);
    }
    if (res.aiFailed) {
      setAiBanner({
        kind: "warn",
        text: res.error || "AI extraction unavailable — please review and fill the manual form below.",
      });
    } else {
      setAiBanner({
        kind: "info",
        text: "AI drafted the fields below. A human must check and confirm every field before creating the case.",
      });
    }
  }

  async function startRecording() {
    setErrorMsg("");
    setAiBanner(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const preview = URL.createObjectURL(blob);
        setAudioPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return preview;
        });
        await uploadAndAnalyze(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Microphone error: ${err.message}. You can still use the manual form below.`
          : "Microphone unavailable. Please use the manual form below."
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  async function uploadAndAnalyze(blob: Blob) {
    setAnalyzing(true);
    setErrorMsg("");
    try {
      const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
      const presign = await apiFetch<{
        uploadUrl: string;
        audioKey: string;
        contentType: string;
      }>("/intake/upload-url", {
        method: "POST",
        body: { extension: ext },
      });

      const putRes = await fetch(presign.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": presign.contentType },
        body: blob,
      });
      if (!putRes.ok) {
        throw new Error(`S3 upload failed (${putRes.status})`);
      }

      const analyzed = await apiFetch<AnalyzeResponse>("/intake/analyze", {
        method: "POST",
        body: { audioKey: presign.audioKey },
      });
      applyDraft(analyzed);
    } catch (err) {
      setAiBanner({
        kind: "warn",
        text: `${err instanceof Error ? err.message : "Voice upload failed"} — manual form is ready below.`,
      });
    } finally {
      setAnalyzing(false);
    }
  }

  async function analyzeText(textToAnalyze: string) {
    if (!textToAnalyze.trim()) return;
    setAnalyzing(true);
    setErrorMsg("");
    try {
      const analyzed = await apiFetch<AnalyzeResponse>("/intake/analyze", {
        method: "POST",
        body: { text: textToAnalyze },
      });
      applyDraft(analyzed);
    } catch (err) {
      setAiBanner({
        kind: "warn",
        text: `${err instanceof Error ? err.message : "AI call failed"} — please fill the manual form below.`,
      });
    } finally {
      setAnalyzing(false);
    }
  }

  async function submitCase(overrideEmergency?: "MEDICAL" | "CHILD_ALONE") {
    setErrorMsg("");
    const med = overrideEmergency === "MEDICAL" || medicalEmergency;
    const child = overrideEmergency === "CHILD_ALONE" || childAlone;

    if (!overrideEmergency && !confirmedFields) {
      setErrorMsg("Please check the human confirmation box after verifying every field.");
      return;
    }
    if (!landmark.trim()) {
      setErrorMsg("Please enter a landmark so a volunteer can locate the person.");
      return;
    }
    if (!med && !child && caseType === "TRANSFER" && !consent) {
      setErrorMsg("Shelter transfer requires recorded person consent (or switch to Blanket Run).");
      return;
    }
    if (
      (caseType === "BLANKET" || caseType === "JACKET") &&
      (!Number.isInteger(quantity) || quantity < 1 || quantity > 5)
    ) {
      setErrorMsg(
        "Item quantity per dispatch is limited to 1-5. Enter 1-5 and check 'More than 5 needed' if a larger group needs follow-up."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        case: CaseItem;
        duplicateWarning: boolean;
        duplicateCaseIds: string[];
      }>("/cases", {
        method: "POST",
        authToken: session?.token,
        body: {
          requestId,
          type: caseType,
          zone,
          landmark: landmark.trim(),
          quantity: caseType === "TRANSFER" ? 1 : quantity,
          moreThanFive: caseType !== "TRANSFER" ? moreThanFive : false,
          estimatedTotal: caseType !== "TRANSFER" && moreThanFive ? estimatedTotal : null,
          consent,
          medicalEmergency: med,
          childAlone: child,
          notes: notes.trim() || transcript.trim(),
          reporterPhone: reporterPhone.trim() || undefined,
        },
      });
      setCreatedCase(res.case);
      setDuplicateIds(res.duplicateCaseIds || []);
      try {
        const prev = JSON.parse(localStorage.getItem("rb_recent_cases") || "[]");
        const entry = {
          caseId: res.case.caseId,
          token: res.case.reporterToken || "",
          type: res.case.type,
          zone: res.case.zone,
          landmark: res.case.landmark,
          createdAt: res.case.createdAt || new Date().toISOString(),
        };
        const updated = [entry, ...prev.filter((x: { caseId: string }) => x.caseId !== entry.caseId)].slice(0, 10);
        localStorage.setItem("rb_recent_cases", JSON.stringify(updated));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create case.");
    } finally {
      setSubmitting(false);
    }
  }

  function resetForNewCase() {
    setCreatedCase(null);
    setRequestId(crypto.randomUUID());
    setTranscript("");
    setSampleText("");
    setLandmark("");
    setNotes("");
    setQuantity(1);
    setMoreThanFive(false);
    setEstimatedTotal(20);
    setConsent(false);
    setMedicalEmergency(false);
    setChildAlone(false);
    setConfirmedFields(false);
    setAiBanner(null);
    setErrorMsg("");
    setAudioPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }

  if (createdCase) {
    const privatePath = `/case/${createdCase.caseId}?token=${encodeURIComponent(
      createdCase.reporterToken || ""
    )}`;
    return (
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h1 style={{ margin: 0 }}>Case Created: {createdCase.caseId}</h1>
          <span className={`badge badge-${createdCase.status}`}>{createdCase.status}</span>
        </div>

        {createdCase.status === "REFERRED" ? (
          <div className="alert alert-danger" style={{ marginTop: "1rem" }}>
            <h2 style={{ marginTop: 0 }}>Emergency Referral — Normal Dispatch Blocked</h2>
            <p style={{ marginBottom: 0 }}>
              Reason: <strong>{createdCase.referralReason}</strong>. Call{" "}
              <strong style={{ fontSize: "1.2rem" }}>{createdCase.referralTarget}</strong> immediately.
            </p>
          </div>
        ) : (
          <div className="alert alert-success" style={{ marginTop: "1rem" }}>
            <p style={{ margin: 0 }}>
              Status: <strong>{createdCase.status}</strong>
              {createdCase.resourceName ? ` — Held at ${cleanResourceName(createdCase.resourceName)}` : ""}
            </p>
          </div>
        )}

        {(createdCase.type === "BLANKET" || createdCase.type === "JACKET") && createdCase.deliveryCode && createdCase.status !== "REFERRED" && (
          <div className="card" style={{ background: "var(--surface-alt)" }}>
            <p className="label">Delivery Code (Keep Private — Read to Volunteer at Handover)</p>
            <div className="code-box">{createdCase.deliveryCode}</div>
            <p className="muted" style={{ marginBottom: 0 }}>
              Never shown to volunteers before handover. Three wrong tries lock entry; you can confirm or reset from your
              private case link.
            </p>
          </div>
        )}

        <div className="card" style={{ background: "var(--surface-alt)" }}>
          <p className="label">Reporter Private Case Link</p>
          <p style={{ wordBreak: "break-all" }}>
            <Link href={privatePath}>{privatePath}</Link>
          </p>
          <div className="row">
            <Link href={privatePath} className="btn">Open Private Case Link</Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const fullUrl = `${window.location.origin}${privatePath}`;
                navigator.clipboard?.writeText(fullUrl);
              }}
            >
              Copy Private Link
            </button>
            <a
              href={whatsappShareUrl(
                `RaenBasera Relief Case ${createdCase.caseId} (${createdCase.type} · ${zoneLabel(createdCase.zone, zones)} — ${createdCase.landmark}): ${typeof window !== "undefined" ? `${window.location.origin}${privatePath}` : privatePath}`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-success"
            >
              <Share2 size={16} /> Share on WhatsApp
            </a>
            <button onClick={resetForNewCase} className="btn btn-secondary">
              Create Another Intake
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <HelplineBanner compact />
      <div className="card">
        <h1 style={{ marginTop: 0 }}>Intake & Safety Gate</h1>
        <p className="muted">
          Tap the mic to record Hindi or Hinglish, or fill the manual form directly.
        </p>

        {session ? (
          <div className="alert alert-info" style={{ padding: "0.55rem 0.85rem", fontSize: "0.86rem" }}>
            Signed in as <strong>{session.user.displayName}</strong> — this report will sync to your{" "}
            <Link href="/track">Track Case</Link> history and count toward your milestone certificate once
            delivered.
          </div>
        ) : (
          <p className="muted" style={{ fontSize: "0.84rem", marginTop: "-0.35rem" }}>
            No login required to report. Want to sync cases across devices & earn milestones?{" "}
            <Link href="/account">Optional Sign In</Link>.
          </p>
        )}

        <div className="row" style={{ marginBottom: "1rem" }}>
          {!recording ? (
            <button onClick={startRecording} disabled={analyzing} className="btn">
              <Mic size={18} /> Tap Mic (Hindi / Hinglish)
            </button>
          ) : (
            <button onClick={stopRecording} className="btn btn-danger recording-pulse">
              <Square size={18} /> Stop & Analyze Voice Note
            </button>
          )}
          {recording && (
            <span className="recording-status">
              <span className="wave-bars" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
              </span>
              Listening · {String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
              {String(recordSeconds % 60).padStart(2, "0")}
            </span>
          )}
          {analyzing && <span className="muted">Uploading & extracting with Strands...</span>}
        </div>

        <details style={{ marginBottom: "0.75rem" }}>
          <summary className="muted" style={{ cursor: "pointer" }}>
            Or test AI extraction with a Hinglish text note (no mic needed)
          </summary>
          <div style={{ marginTop: "0.75rem" }}>
            <div className="row" style={{ marginBottom: "0.5rem" }}>
              {SAMPLE_CLIPS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSampleText(s.text);
                    analyzeText(s.text);
                  }}
                >
                  <Sparkles size={14} /> {s.label}
                </button>
              ))}
            </div>
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Paste Hindi/Hinglish note..."
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary"
                disabled={analyzing}
                onClick={() => analyzeText(sampleText)}
              >
                Extract Fields
              </button>
            </div>
          </div>
        </details>

        {audioPreviewUrl && (
          <div className="field" style={{ marginTop: "0.25rem" }}>
            <label className="label">Recorded Voice Playback</label>
            <audio controls src={audioPreviewUrl} style={{ width: "100%", height: 38 }} />
          </div>
        )}

        {transcript && (
          <div className="alert alert-info">
            <strong>Transcript:</strong> {transcript}
          </div>
        )}
        {aiBanner && (
          <div className={`alert ${aiBanner.kind === "warn" ? "alert-warn" : "alert-info"}`}>
            {aiBanner.text}
          </div>
        )}
      </div>

      {/* Safety Gate */}
      <div className="card" style={{ borderColor: "#fca5a5" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h2 style={{ margin: 0, color: "#991b1b" }}>
              <AlertTriangle size={18} style={{ verticalAlign: "middle" }} /> Emergency Triage Gate
            </h2>
            <p className="muted" style={{ marginBottom: 0 }}>
              If someone has a medical emergency or is an unaccompanied child, trigger referral (blocks
              normal dispatch).
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn btn-danger"
              disabled={submitting}
              onClick={() => submitCase("MEDICAL")}
            >
              Medical Emergency (112 / 108)
            </button>
            <button
              type="button"
              className="btn btn-warn"
              disabled={submitting}
              onClick={() => submitCase("CHILD_ALONE")}
            >
              Child Alone (1098 / 112)
            </button>
          </div>
        </div>
        {(medicalEmergency || childAlone) && (
          <div className="alert alert-danger" style={{ marginTop: "0.75rem", marginBottom: 0 }}>
            <strong>AI / Keyword Safety Alert:</strong>{" "}
            {medicalEmergency ? "Medical emergency detected (112 / 108). " : ""}
            {childAlone ? "Unaccompanied child detected (1098 / 112). " : ""}
            Submitting will mark this case <strong>REFERRED</strong>.
          </div>
        )}
      </div>

      {/* Human-confirmed Form */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Human Confirmation Form</h2>

        {duplicateIds.length > 0 && (
          <div className="alert alert-warn">
            <strong>Possible Duplicate:</strong> Open case(s) already exist at this zone & landmark:{" "}
            {duplicateIds.join(", ")}.
          </div>
        )}

        {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}

        <div className="grid-2">
          <div className="field">
            <label className="label">Request Type</label>
            <select
              className="select"
              value={caseType}
              onChange={(e) => {
                const val = e.target.value as "BLANKET" | "JACKET" | "TRANSFER";
                setCaseType(val);
                if (val === "TRANSFER") {
                  setQuantity(1);
                  setMoreThanFive(false);
                }
              }}
            >
              <option value="BLANKET">Blanket Run</option>
              <option value="JACKET">Jacket / Sweater Run</option>
              <option value="TRANSFER">Shelter Transfer (requires consent)</option>
            </select>
          </div>

          <div className="field">
            <label className="label">Preset Zone</label>
            <select className="select" value={zone} onChange={(e) => setZone(e.target.value)}>
              {zones.map((z) => {
                const zBeds = resources
                  .filter((r) => r.zone === z.id && r.resourceType === "SHELTER")
                  .reduce((s, r) => s + Number(r.availableCount || 0), 0);
                const zBlankets = resources
                  .filter((r) => r.zone === z.id && r.resourceType === "BLANKET_HUB")
                  .reduce((s, r) => s + Number(r.availableCount || 0), 0);
                const zJackets = resources
                  .filter((r) => r.zone === z.id && r.resourceType === "BLANKET_HUB")
                  .reduce((s, r) => s + Number(r.jacketsAvailable || 0), 0);
                const stockLabel = resources.length
                  ? ` — ${zBeds} beds · ${zBlankets} blankets · ${zJackets} jackets free`
                  : "";
                return (
                  <option key={z.id} value={z.id}>
                    {z.label}
                    {stockLabel}
                  </option>
                );
              })}
            </select>
            {resources.length > 0 &&
              caseType === "TRANSFER" &&
              resources
                .filter((r) => r.zone === zone && r.resourceType === "SHELTER")
                .reduce((s, r) => s + Number(r.availableCount || 0), 0) === 0 && (
                <p className="muted" style={{ color: "#b45309", marginTop: "0.35rem", marginBottom: 0 }}>
                  0 beds currently free in {zoneLabel(zone, zones)} — a
                  transfer will start in WAITING.
                </p>
              )}
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="label">Exact Landmark *</label>
            <input
              className="input"
              placeholder="e.g. Outside Gate 2 ticket counter"
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="label">
              Quantity {caseType === "TRANSFER" ? "(1 bed)" : caseType === "JACKET" ? "(1-5 jackets/sweaters)" : "(1-5 blankets)"}
            </label>
            <input
              type="number"
              min={1}
              max={caseType === "TRANSFER" ? 1 : 5}
              disabled={caseType === "TRANSFER"}
              className="input"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
          </div>
        </div>

        {caseType !== "TRANSFER" && (
          <div className="field">
            <label className="row" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={moreThanFive}
                onChange={(e) => setMoreThanFive(e.target.checked)}
              />
              <span>
                More than 5 {caseType === "JACKET" ? "jackets/sweaters" : "blankets"} needed (bulk / group follow-up needed)
              </span>
            </label>
            {moreThanFive && (
              <div className="alert alert-info" style={{ marginTop: "0.5rem", marginBottom: 0 }}>
                <div className="field" style={{ marginBottom: "0.5rem" }}>
                  <label className="label" style={{ color: "#0f766e" }}>
                    Estimated Total {caseType === "JACKET" ? "Jackets" : "Blankets"} Needed (6–50)
                  </label>
                  <input
                    type="number"
                    min={6}
                    max={50}
                    className="input"
                    style={{ width: 120 }}
                    value={estimatedTotal}
                    onChange={(e) => setEstimatedTotal(Number(e.target.value) || 20)}
                  />
                </div>
                Starter dispatch reserves <strong>1–5 {caseType === "JACKET" ? "jackets" : "blankets"}</strong> first
                (so an unverified report cannot lock all stock). Once a volunteer verifies on-site,
                they can dispatch the remaining items directly from the Volunteer Dispatch board.
              </div>
            )}
          </div>
        )}

        <div className="field">
          <label className="label">Notes (Hinglish / English)</label>
          <textarea
            rows={2}
            className="textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="label">Your Contact Phone Number (optional — visible only to verified volunteers)</label>
          <input
            type="tel"
            className="input"
            placeholder="e.g. +91 98765 43210 so volunteers can call for directions"
            value={reporterPhone}
            onChange={(e) => setReporterPhone(e.target.value)}
          />
        </div>

        {caseType === "TRANSFER" && (
          <div className="field">
            <label className="row" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>Person explicitly consented to indoor shelter transfer</span>
            </label>
          </div>
        )}

        <div className="field">
          <label className="row" style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={medicalEmergency}
              onChange={(e) => setMedicalEmergency(e.target.checked)}
            />
            <span>Medical emergency flag (routes to REFERRED 112 / 108)</span>
          </label>
          <label className="row" style={{ cursor: "pointer", marginTop: "0.35rem" }}>
            <input
              type="checkbox"
              checked={childAlone}
              onChange={(e) => setChildAlone(e.target.checked)}
            />
            <span>Unaccompanied child flag (routes to REFERRED 1098 / 112)</span>
          </label>
        </div>

        <div className="field" style={{ padding: "0.75rem", background: "var(--surface-alt)", borderRadius: 8 }}>
          <label className="row" style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={confirmedFields}
              onChange={(e) => setConfirmedFields(e.target.checked)}
            />
            <span>
              <strong>I confirm every field above is accurate.</strong>
            </span>
          </label>
        </div>

        <button
          type="button"
          className="btn btn-success"
          disabled={submitting}
          onClick={() => submitCase()}
        >
          <CheckCircle2 size={18} />
          {submitting ? "Creating Case..." : "Confirm & Create Tracked Case"}
        </button>
      </div>
    </div>
  );
}
