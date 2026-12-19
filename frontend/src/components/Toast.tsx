"use client";

import { useEffect } from "react";
import { X, CheckCircle2, AlertTriangle } from "lucide-react";

export interface ToastMessage {
  kind: "success" | "danger" | "warn";
  text: string;
}

export default function Toast({
  message,
  onClose,
}: {
  message: ToastMessage | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 4500);
    return () => clearTimeout(t);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      <div className={`toast toast-${message.kind}`}>
        <span style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
          {message.kind === "success" ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
        </span>
        <span style={{ flex: 1 }}>{message.text}</span>
        <button
          type="button"
          onClick={onClose}
          className="toast-close"
          aria-label="Dismiss notification"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
