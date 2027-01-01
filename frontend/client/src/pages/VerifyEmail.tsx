import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, MailCheck, RefreshCw } from "lucide-react";
import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  fetchCurrentUser,
  requestEmailVerificationApi,
  verifyEmailTokenApi,
} from "../services/api";

interface VerifyEmailProps {
  onNavigate: (path: string) => void;
  onUserUpdated?: (user: { id?: string; name: string; email: string; emailVerified?: boolean }) => void;
}

export default function VerifyEmail({ onNavigate, onUserUpdated }: VerifyEmailProps) {
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [message, setMessage] = useState<string>("");
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [hasToken] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)));
  const capturedRef = useRef(false);

  useEffect(() => {
    if (capturedRef.current) return;
    capturedRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");

    if (!token) {
      setStatus("idle");
      setMessage("No verification token was provided in the link.");
      return;
    }

    // LL-056: Immediately strip the opaque token from the browser URL after capture.
    window.history.replaceState({}, document.title, window.location.pathname);

    setStatus("verifying");
    verifyEmailTokenApi(token)
      .then(async (res) => {
        if (res?.success && res.user) {
          setStatus("verified");
          setMessage(`Email address ${res.user.email || ""} has been verified.`);
          // LL-062: Never overwrite the active authenticated session profile with another account's verification response.
          if (localStorage.getItem(AUTH_TOKEN_KEY)) {
            try {
              const refreshed = await fetchCurrentUser();
              if (refreshed?.user) {
                localStorage.setItem(AUTH_USER_KEY, JSON.stringify(refreshed.user));
                onUserUpdated?.(refreshed.user);
                if (refreshed.user.email && res.user.email && refreshed.user.email !== res.user.email) {
                  setMessage(
                    `Email ${res.user.email} was verified. Your currently signed-in account remains ${refreshed.user.email}.`
                  );
                }
              }
            } catch {
              // Keep currently authenticated session untouched on refresh failure.
            }
          }
        } else {
          setStatus("error");
          setMessage(res?.error || "Verification link is invalid or expired.");
        }
      })
      .catch((err: any) => {
        setStatus("error");
        setMessage(err?.response?.data?.error || "Verification link is invalid, expired, or already used.");
      });
  }, [onUserUpdated]);

  const handleResend = async () => {
    setResending(true);
    setResendMessage(null);
    setResendError(null);
    try {
      const res = await requestEmailVerificationApi();
      if (res?.success) {
        setResendMessage(
          res.deliveryMode === "SMTP_SENT"
            ? `Verification email sent to ${res.email}.`
            : `Verification request created (${res.deliveryMode}). Check server logs in development.`
        );
      }
    } catch (err: any) {
      const code = err?.response?.data?.code;
      setResendError(
        code === "SMTP_UNAVAILABLE"
          ? "Email verification service is unavailable because SMTP is not configured. External collaboration remains disabled."
          : err?.response?.data?.error || "Unable to resend verification email right now."
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px", background: "#0b0f0a", color: "#eef2e8" }}>
      <div className="panel" style={{ maxWidth: "460px", width: "100%", padding: "28px" }}>
        <div className="eyebrow" style={{ marginBottom: "10px" }}>
          <span className="eyebrow-line" /> EMAIL VERIFICATION
        </div>
        <h1 style={{ fontSize: "24px", margin: "0 0 12px", display: "flex", alignItems: "center", gap: "10px" }}>
          <MailCheck size={22} color="var(--lime)" /> Verify email address
        </h1>

        {status === "verifying" && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#b7bcb2", fontSize: "14px", marginBottom: "16px" }}>
            <Loader2 size={16} className="animate-spin" /> Confirming your verification token...
          </div>
        )}

        {status === "verified" && (
          <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", color: "#a9e088", fontSize: "14px", marginBottom: "16px" }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
            <span>{message}</span>
          </div>
        )}

        {status === "error" && (
          <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", color: "#ff9c92", fontSize: "14px", marginBottom: "16px" }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
            <span>{message}</span>
          </div>
        )}

        {status === "idle" && (
          <p style={{ color: "#b7bcb2", fontSize: "13.5px", marginBottom: "16px" }}>{message}</p>
        )}

        {hasToken && status !== "verified" && (
          <div style={{ marginBottom: "16px" }}>
            <button className="secondary-button" onClick={handleResend} disabled={resending} style={{ width: "100%", justifyContent: "center" }}>
              {resending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              Resend verification email
            </button>
            {resendMessage && <p style={{ color: "#a9e088", fontSize: "12.5px", marginTop: "8px" }}>{resendMessage}</p>}
            {resendError && <p style={{ color: "#ff9c92", fontSize: "12.5px", marginTop: "8px" }}>{resendError}</p>}
          </div>
        )}

        <button className="lime-button" onClick={() => onNavigate(hasToken ? "/workspace" : "/login")} style={{ width: "100%", justifyContent: "center" }}>
          <ArrowLeft size={14} /> {hasToken ? "Return to workspace" : "Go to sign in"}
        </button>
      </div>
    </div>
  );
}
