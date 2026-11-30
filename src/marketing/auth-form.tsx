"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { confirmEmail, submitCredentials } from "@/app/(marketing)/auth/actions";
import { accountPath, type AccountIntent } from "@/lib/account-paths";
import {
  getFirebaseClientConfig,
  loginWithGitHub,
  loginWithGoogle,
  mapFirebaseAuthError,
  preloadFirebaseAuth,
} from "@/lib/firebase/client";
import { clearWebsiteSessionCache, setWebsiteSessionProfile } from "./website-session";
export { SignOutForm } from "./sign-out-form";
import styles from "./account.module.css";

const FIREBASE_SESSION_EXCHANGE_TIMEOUT_MS = 20_000;

export function AuthForm({ mode, intent, configured }: {
  mode: "signup" | "login";
  intent: AccountIntent;
  configured: boolean;
}) {
  const [state, action, pending] = useActionState(submitCredentials.bind(null, mode), {});
  const formRef = useRef<HTMLFormElement>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpError, setOtpError] = useState("");
  const [otpHint, setOtpHint] = useState("");
  const [oauthProvider, setOauthProvider] = useState<"google" | "github" | null>(null);
  const [oauthStage, setOauthStage] = useState<"popup" | "verifying" | "redirecting">("popup");
  const [oauthError, setOauthError] = useState("");
  const [pendingOAuth, setPendingOAuth] = useState<{
    provider: "google" | "github";
    idToken: string;
    email: string;
    challengeToken: string;
  } | null>(null);
  const [oauthOtpCode, setOauthOtpCode] = useState("");
  const [oauthOtpHint, setOauthOtpHint] = useState("");
  const isSignup = mode === "signup";
  const firebaseEnabled = Boolean(getFirebaseClientConfig());

  useEffect(() => {
    if (firebaseEnabled) {
      preloadFirebaseAuth();
    }

    const dashboardUrl = (process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL || "").trim().replace(/\/+$/, "");
    if (intent === "trial" && dashboardUrl) {
      void fetch(`${dashboardUrl}/api/health`, { mode: "no-cors" }).catch(() => undefined);
    }

    const resetOnPageRestore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setOauthProvider(null);
        setOauthStage("popup");
      }
    };
    window.addEventListener("pageshow", resetOnPageRestore);
    return () => window.removeEventListener("pageshow", resetOnPageRestore);
  }, [firebaseEnabled, intent]);

  function oauthButtonLabel(provider: "google" | "github") {
    const providerTitle = provider === "google" ? "Google" : "GitHub";
    if (oauthProvider !== provider) return `Continue with ${providerTitle}`;
    if (oauthStage === "verifying") return "Signing you in…";
    if (oauthStage === "redirecting") return intent === "trial" ? "Opening workspace…" : "Redirecting…";
    return `Connecting ${providerTitle}…`;
  }

  async function exchangeFirebaseSession(payload: {
    provider: "google" | "github";
    idToken: string;
    otpCode?: string;
    otpChallengeToken?: string;
  }) {
    setOauthStage("verifying");
    setOauthProvider(payload.provider);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), FIREBASE_SESSION_EXCHANGE_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch("/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken: payload.idToken,
          intent,
          ...(payload.otpCode ? { otpCode: payload.otpCode } : {}),
          ...(payload.otpChallengeToken ? { otpChallengeToken: payload.otpChallengeToken } : {}),
        }),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if ((fetchErr as { name?: string })?.name === "AbortError") {
        throw Object.assign(new Error("Sign-in timed out."), { code: "myco/auth-timeout" });
      }
      throw fetchErr;
    } finally {
      window.clearTimeout(timeoutId);
    }

    const result = (await response.json()) as {
      ok?: boolean;
      error?: string;
      requiresOtp?: boolean;
      email?: string;
      challengeToken?: string;
      devPreviewCode?: string;
      message?: string;
      redirectTo?: string;
      profile?: { name?: string };
    };

    if (!response.ok || !result.ok) {
      setOauthError(result.error || "Unable to complete sign-in. Please try again.");
      setOauthProvider(null);
      setOauthStage("popup");
      return;
    }

    if (result.requiresOtp && result.challengeToken && result.email) {
      setPendingOAuth({
        provider: payload.provider,
        idToken: payload.idToken,
        email: result.email,
        challengeToken: result.challengeToken,
      });
      setOauthOtpHint(
        result.devPreviewCode
          ? `Local dev OTP: ${result.devPreviewCode} (valid for 10 minutes)`
          : result.message || `Enter the 6-digit verification code sent to ${result.email}.`
      );
      setOauthProvider(null);
      setOauthStage("popup");
      return;
    }

    clearWebsiteSessionCache({ notify: false });
    if (result.profile?.name) {
      setWebsiteSessionProfile({ name: result.profile.name });
    }
    setOauthStage("redirecting");
    window.location.assign(result.redirectTo || "/");
  }

  async function handleSocialSignIn(provider: "google" | "github") {
    if (!configured || oauthProvider || pending) return;
    setOauthError("");
    setPendingOAuth(null);
    setOauthOtpCode("");
    setOauthOtpHint("");
    setOauthStage("popup");
    setOauthProvider(provider);

    try {
      const authResult =
        provider === "github" ? await loginWithGitHub() : await loginWithGoogle();
      await exchangeFirebaseSession({ provider, idToken: authResult.idToken });
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      setOauthError(mapped.message);
      setOauthProvider(null);
      setOauthStage("popup");
    }
  }

  async function handleVerifyOAuthOtp() {
    if (!pendingOAuth || oauthProvider || pending) return;
    setOauthError("");
    try {
      await exchangeFirebaseSession({
        provider: pendingOAuth.provider,
        idToken: pendingOAuth.idToken,
        otpCode: oauthOtpCode,
        otpChallengeToken: pendingOAuth.challengeToken,
      });
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      setOauthError(mapped.message);
      setOauthProvider(null);
      setOauthStage("popup");
    }
  }

  async function handleResendOAuthOtp() {
    if (!pendingOAuth || oauthProvider || pending) return;
    setOauthError("");
    try {
      await exchangeFirebaseSession({
        provider: pendingOAuth.provider,
        idToken: pendingOAuth.idToken,
      });
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      setOauthError(mapped.message);
      setOauthProvider(null);
      setOauthStage("popup");
    }
  }

  async function sendSignupOtp() {
    if (!configured || otpSending || pending) return;
    if (formRef.current && !formRef.current.reportValidity()) return;

    if (password.length < 8) {
      setOtpError("Use at least 8 characters for your password.");
      return;
    }
    if (!/[A-Z]/.test(password)) {
      setOtpError("Include at least one uppercase letter in your password.");
      return;
    }
    if (!/[\p{P}\p{S}]/u.test(password)) {
      setOtpError("Include at least one special character in your password.");
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setOtpError("Your password is too long. Use fewer characters and try again.");
      return;
    }

    setOtpError("");
    setOtpHint("");
    setOtpSending(true);
    try {
      const response = await fetch("/api/auth/email-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        error?: string;
        challengeToken?: string;
        devPreviewCode?: string;
        message?: string;
      };
      if (!response.ok || !result.ok || !result.challengeToken) {
        setOtpError(result.error || "Unable to send verification code. Please try again.");
        return;
      }
      setOtpChallengeToken(result.challengeToken);
      setOtpStep(true);
      setOtpHint(
        result.devPreviewCode
          ? `Local dev OTP: ${result.devPreviewCode} (valid for 10 minutes)`
          : result.message || `Enter the 6-digit verification code sent to ${email}.`
      );
    } catch {
      setOtpError("Network error while sending verification code. Please try again.");
    } finally {
      setOtpSending(false);
    }
  }

  return (
    <>
      <h1 id="account-heading">
        {pendingOAuth
          ? "Verify your email"
          : isSignup
          ? "Create your Myco account"
          : "Sign in to Myco"}
      </h1>
      <p className={styles.intro}>
        {pendingOAuth
          ? `Enter the 6-digit verification code sent to ${pendingOAuth.email}.`
          : isSignup
          ? "Get started with Myco PR Review."
          : "Enter your work email or sign in with Google or GitHub."}
      </p>
      {firebaseEnabled && (
        <div className={styles.oauthSection}>
          {!pendingOAuth && (
            <div className={styles.oauthButtons}>
              <button
                type="button"
                className={styles.oauthButton}
                disabled={!configured || Boolean(oauthProvider) || pending}
                onClick={() => void handleSocialSignIn("google")}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>{oauthButtonLabel("google")}</span>
              </button>
              <button
                type="button"
                className={styles.oauthButton}
                disabled={!configured || Boolean(oauthProvider) || pending}
                onClick={() => void handleSocialSignIn("github")}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 .5C5.37.5 0 5.78 0 12.29c0 5.21 3.438 9.63 8.205 11.19.6.11.82-.26.82-.57 0-.28-.01-1.03-.02-2.02-3.338.71-4.042-1.58-4.042-1.58-.546-1.36-1.333-1.72-1.333-1.72-1.089-.73.083-.72.083-.72 1.205.08 1.838 1.21 1.838 1.21 1.07 1.81 2.809 1.29 3.495.98.108-.76.417-1.29.76-1.58-2.665-.3-5.466-1.31-5.466-5.84 0-1.29.465-2.34 1.235-3.17-.124-.3-.535-1.5.117-3.13 0 0 1.008-.32 3.3 1.21.957-.26 1.983-.39 3.003-.4 1.02.01 2.047.14 3.006.4 2.29-1.53 3.296-1.21 3.296-1.21.654 1.63.243 2.83.12 3.13.77.83 1.233 1.88 1.233 3.17 0 4.54-2.807 5.54-5.48 5.83.43.36.815 1.08.815 2.18 0 1.57-.015 2.84-.015 3.23 0 .31.216.69.825.57C20.565 21.92 24 17.5 24 12.29 24 5.78 18.627.5 12 .5Z" />
                </svg>
                <span>{oauthButtonLabel("github")}</span>
              </button>
            </div>
          )}
          {pendingOAuth && (
            <div className={styles.field} style={{ padding: "14px", borderRadius: "10px", border: "1px solid #354b62", background: "#0c1118" }}>
              <label htmlFor="oauthOtpCode">
                Verify your {pendingOAuth.provider === "google" ? "Google" : "GitHub"} email ({pendingOAuth.email}) <span className={styles.required} aria-hidden="true">*</span>
              </label>
              <input
                id="oauthOtpCode"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                autoFocus
                autoComplete="one-time-code"
                placeholder="Enter 6-digit OTP"
                value={oauthOtpCode}
                onChange={(event) => {
                  setOauthOtpCode(event.target.value.replace(/\D+/g, "").slice(0, 6));
                  if (oauthError) setOauthError("");
                }}
              />
              {oauthOtpHint && <span className={styles.hint}>{oauthOtpHint}</span>}
              <button
                type="button"
                className={styles.button}
                disabled={Boolean(oauthProvider) || pending || oauthOtpCode.length !== 6}
                onClick={() => void handleVerifyOAuthOtp()}
              >
                {oauthProvider ? "Verifying & signing in…" : "Verify & continue"}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <div style={{ display: "flex", gap: "14px", fontSize: "13px", marginTop: "4px" }}>
                <button type="button" className={styles.textButton} disabled={Boolean(oauthProvider) || pending} onClick={() => void handleResendOAuthOtp()}>
                  Resend code
                </button>
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={Boolean(oauthProvider) || pending}
                  onClick={() => {
                    setPendingOAuth(null);
                    setOauthOtpCode("");
                    setOauthOtpHint("");
                    setOauthError("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {oauthError && <p className={styles.error} role="alert">{oauthError}</p>}
          {!pendingOAuth && <div className={styles.oauthDivider}><span>or continue with email</span></div>}
        </div>
      )}
      {!pendingOAuth && (
      <form
        ref={formRef}
        action={action}
        className={styles.form}
        onSubmit={(event) => {
          if (isSignup && !otpStep) {
            event.preventDefault();
            void sendSignupOtp();
            return;
          }
          clearWebsiteSessionCache({ notify: false });
        }}
      >
        <input type="hidden" name="intent" value={intent} />
        {isSignup && otpChallengeToken && (
          <input type="hidden" name="otpChallengeToken" value={otpChallengeToken} />
        )}
        {isSignup && (
          <div className={styles.field}>
            <label htmlFor="fullName">Full name <span className={styles.required} aria-hidden="true">*</span></label>
            <input id="fullName" name="fullName" autoComplete="name" required maxLength={100}
              value={fullName} onChange={(event) => {
                setFullName(event.target.value);
                if (otpError) setOtpError("");
              }} />
          </div>
        )}
        <div className={styles.field}>
          <label htmlFor="email">Work email <span className={styles.required} aria-hidden="true">*</span></label>
          <input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none"
            spellCheck={false} required maxLength={254}
            value={email} onChange={(event) => {
              const nextEmail = event.target.value;
              setEmail(nextEmail);
              if (otpError) setOtpError("");
              if (otpStep) {
                setOtpStep(false);
                setOtpChallengeToken("");
                setOtpCode("");
                setOtpHint("");
              }
            }} />
        </div>
        <div className={styles.field}>
          <label htmlFor="password">Password <span className={styles.required} aria-hidden="true">*</span></label>
          <div className={styles.password}>
            <input id="password" name="password" type={passwordVisible ? "text" : "password"}
              autoComplete={isSignup ? "new-password" : "current-password"} required
              minLength={isSignup ? 8 : undefined} maxLength={isSignup ? 72 : 1024}
              value={password} onChange={(event) => {
                setPassword(event.target.value);
                if (otpError) setOtpError("");
              }}
              aria-describedby={isSignup ? "password-hint" : undefined} />
            <button type="button" aria-label={passwordVisible ? "Hide password" : "Show password"}
              onClick={() => setPasswordVisible(!passwordVisible)}>
              {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {isSignup && <span id="password-hint" className={styles.hint}>Use at least 8 characters, including an uppercase letter and a special character.</span>}
        </div>
        {isSignup && otpStep && (
          <div className={styles.field}>
            <label htmlFor="otpCode">Email verification code <span className={styles.required} aria-hidden="true">*</span></label>
            <input
              id="otpCode"
              name="otpCode"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
              placeholder="Enter 6-digit OTP"
              value={otpCode}
              onChange={(event) => setOtpCode(event.target.value.replace(/\D+/g, "").slice(0, 6))}
            />
            {otpHint && <span className={styles.hint}>{otpHint}</span>}
            <div style={{ display: "flex", gap: "14px", fontSize: "13px", marginTop: "4px" }}>
              <button type="button" className={styles.textButton} disabled={otpSending || pending} onClick={() => void sendSignupOtp()}>
                {otpSending ? "Sending…" : "Resend code"}
              </button>
              <button
                type="button"
                className={styles.textButton}
                disabled={otpSending || pending}
                onClick={() => {
                  setOtpStep(false);
                  setOtpChallengeToken("");
                  setOtpCode("");
                  setOtpError("");
                  setOtpHint("");
                }}
              >
                Change email
              </button>
            </div>
          </div>
        )}
        {(otpError || state.error) && <p className={styles.error} role="alert">{otpError || state.error}</p>}
        {!configured && <p className={styles.notice} id="auth-unavailable">This preview can’t create accounts or sign you in yet.</p>}
        {isSignup && !otpStep ? (
          <button
            className={styles.button}
            type="button"
            disabled={otpSending || pending || !configured}
            aria-describedby={!configured ? "auth-unavailable" : undefined}
            onClick={() => void sendSignupOtp()}
          >
            {otpSending ? "Sending verification code…" : "Create account"}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        ) : (
          <button
            className={styles.button}
            type="submit"
            disabled={pending || otpSending || !configured}
            aria-describedby={!configured ? "auth-unavailable" : undefined}
          >
            {pending
              ? (isSignup ? "Verifying & creating account…" : "Signing in…")
              : (isSignup ? "Verify & create account" : "Sign in")}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        )}
      </form>
      )}
      {!pendingOAuth && (
        <p className={styles.switch}>
          {isSignup ? "Already have an account?" : "New to Myco?"}{" "}
          <Link href={accountPath(isSignup ? "/login" : "/signup", intent)}>
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      )}
    </>
  );
}

export function ConfirmEmailForm({ token, code, configured }: {
  token?: string;
  code?: string;
  configured: boolean;
}) {
  const [state, action, pending] = useActionState(confirmEmail, {});

  return (
    <form action={action} className={styles.form} onSubmit={() => clearWebsiteSessionCache({ notify: false })}>
      {token && <input type="hidden" name="token" value={token} />}
      {code && <input type="hidden" name="code" value={code} />}
      {!configured && <p className={styles.notice}>Account confirmation is unavailable right now.</p>}
      {state.error && <p className={styles.error} role="alert">{state.error}</p>}
      <button className={styles.button} disabled={pending || !configured}>
        {pending ? "Confirming…" : "Confirm email"} <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}
