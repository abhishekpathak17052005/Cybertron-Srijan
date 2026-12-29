import { FormEvent, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, loginAccount, registerAccount } from "../services/api";

type AuthMode = "login" | "register";

type AuthProps = {
  mode: AuthMode;
  onNavigate?: (path: string) => void;
  onLogin?: (user: { id?: string; name: string; email: string }) => void;
};

function goTo(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export default function Auth({ mode, onNavigate, onLogin }: AuthProps) {
  const isLogin = mode === "login";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleNavigate = (path: string) => {
    setError(null);
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    goTo(path);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = isLogin
        ? await loginAccount({ email: email.trim(), password })
        : await registerAccount({ name: name.trim(), email: email.trim(), password });

      if (!res?.success || !res?.token || !res?.user) {
        throw new Error(res?.error || "Authentication failed. Please try again.");
      }

      localStorage.setItem(AUTH_TOKEN_KEY, res.token);
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));

      if (onLogin) {
        onLogin(res.user);
        return;
      }
      handleNavigate("/workspace");
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || "Unable to sign in. Please try again.";
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <nav className="auth-nav">
        <button className="public-brand" onClick={() => handleNavigate("/")}>
          <span className="public-brand-mark"><ShieldCheck size={17} /></span>
          <span><strong>LegalLens</strong><small>Contract intelligence</small></span>
        </button>
        <button className="auth-back" onClick={() => handleNavigate("/")}><ArrowLeft size={14} /> Back to home</button>
      </nav>

      <section className="auth-layout">
        <div className="auth-message">
          <div className="public-eyebrow"><span /> PRIVATE BY DESIGN</div>
          <h1>{isLogin ? "Welcome back to clearer decisions." : "Build your private contract desk."}</h1>
          <p>
            {isLogin
              ? "Sign in to access your isolated, 24-hour ephemeral document workspace."
              : "Create an account to isolate your documents, risk reports, and RAG queries securely."}
          </p>
        </div>

        <Card className="auth-card">
          <CardHeader className="auth-card-header">
            <span className="auth-card-kicker">{isLogin ? "RETURNING WORKSPACE" : "NEW WORKSPACE"}</span>
            <CardTitle>{isLogin ? "Sign in to LegalLens" : "Create your LegalLens account"}</CardTitle>
            <CardDescription>
              {isLogin
                ? "Your documents are isolated to your account and expire after 24 hours."
                : "Passwords are hashed with scrypt and sessions expire automatically."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="auth-form" onSubmit={handleSubmit}>
              {!isLogin && (
                <label>
                  Full name
                  <Input
                    type="text"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    minLength={2}
                    maxLength={80}
                    required
                    disabled={isSubmitting}
                  />
                </label>
              )}
              <label>
                Email address
                <Input
                  type="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={isSubmitting}
                />
              </label>
              <label>
                Password
                <span className="password-field">
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder={isLogin ? "Enter your password" : "Minimum 8 characters"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={isLogin ? 1 : 8}
                    required
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
              </label>

              {error && (
                <div className="upload-error" role="alert" style={{ marginTop: 0 }}>
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              <Button type="submit" className="auth-submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> {isLogin ? "Signing in…" : "Creating account…"}
                  </>
                ) : (
                  <>
                    {isLogin ? "Enter workspace" : "Create private workspace"} <ArrowRight size={16} />
                  </>
                )}
              </Button>
            </form>

            <p className="auth-switch">
              {isLogin ? "New to LegalLens?" : "Already have an account?"}{" "}
              <button type="button" onClick={() => handleNavigate(isLogin ? "/register" : "/login")}>
                {isLogin ? "Create an account" : "Sign in"}
              </button>
            </p>
            <p className="auth-legal">
              Documents are processed in memory and may be sent to the configured AI provider for analysis (enable PII redaction before upload).
            </p>
          </CardContent>
        </Card>
      </section>
      <footer className="public-footer auth-footer">
        <span><LockKeyhole size={13} /> Session-scoped & owner-isolated</span>
        <span>LegalLens / Private intelligence layer</span>
      </footer>
    </main>
  );
}
