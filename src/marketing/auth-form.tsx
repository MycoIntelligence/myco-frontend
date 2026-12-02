"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { confirmEmail, submitCredentials } from "@/app/(marketing)/auth/actions";
import { accountPath, type AccountIntent } from "@/lib/account-paths";
import { getBrowserDeviceFingerprint } from "@/lib/device-fingerprint";
import {
  getFirebaseClientConfig,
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
  const [forgotMode, setForgotMode] = useState(false);
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [resetChallengeToken, setResetChallengeToken] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resetPasswordVisible, setResetPasswordVisible] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetHint, setResetHint] = useState("");
  const [resetSuccessMessage, setResetSuccessMessage] = useState("");
  const [resetOAuthPrompt, setResetOAuthPrompt] = useState<"google" | "github" | "both" | null>(null);
  const [authRedirectPrompt, setAuthRedirectPrompt] = useState<"signup" | "login" | "google" | null>(null);
  const [oauthRedirectPrompt, setOauthRedirectPrompt] = useState<"signup" | "login" | null>(null);
  const [hideActionError, setHideActionError] = useState(false);
  const [deviceFingerprint, setDeviceFingerprint] = useState("");
  const isSignup = mode === "signup";
  const firebaseEnabled = Boolean(getFirebaseClientConfig());

  useEffect(() => {
    let idleHandle: number | null = null;
    const win =
      typeof window !== "undefined"
        ? (window as unknown as Window & {
            requestIdleCallback?: (cb: () => void) => number;
            cancelIdleCallback?: (id: number) => void;
          })
        : null;
    if (isSignup && win) {
      const warmFingerprint = () => {
        void getBrowserDeviceFingerprint().then((fp) => {
          if (fp) setDeviceFingerprint(fp);
        });
      };
      if (typeof win.requestIdleCallback === "function") {
        idleHandle = win.requestIdleCallback(warmFingerprint);
      } else {
        idleHandle = win.setTimeout(warmFingerprint, 150);
      }
    }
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
    win?.addEventListener("pageshow", resetOnPageRestore);
    return () => {
      win?.removeEventListener("pageshow", resetOnPageRestore);
      if (idleHandle !== null && win) {
        if (typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(idleHandle);
        } else {
          win.clearTimeout(idleHandle);
        }
      }
    };
  }, [firebaseEnabled, intent, isSignup]);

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
      const fp = deviceFingerprint || (await getBrowserDeviceFingerprint());
      if (fp && fp !== deviceFingerprint) setDeviceFingerprint(fp);
      response = await fetch("/api/auth/firebase", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(fp ? { "x-myco-device-fp": fp } : {}),
        },
        body: JSON.stringify({
          idToken: payload.idToken,
          mode,
          intent,
          ...(payload.otpCode ? { otpCode: payload.otpCode } : {}),
          ...(payload.otpChallengeToken ? { otpChallengeToken: payload.otpChallengeToken } : {}),
          ...(fp ? { deviceFingerprint: fp } : {}),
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
      code?: string;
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
      if (result.code === "ACCOUNT_NOT_FOUND") {
        setOauthRedirectPrompt("signup");
      } else if (result.code === "ACCOUNT_EXISTS") {
        setOauthRedirectPrompt("login");
      } else {
        setOauthRedirectPrompt(null);
      }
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
    setOauthRedirectPrompt(null);
    setPendingOAuth(null);
    setOauthOtpCode("");
    setOauthOtpHint("");
    setOauthStage("popup");
    setOauthProvider(provider);

    try {
      const authResult = await loginWithGoogle();
      await exchangeFirebaseSession({ provider: "google", idToken: authResult.idToken });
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

  async function sendAuthOtp() {
    if (!configured || otpSending || pending) return;
    if (formRef.current && !formRef.current.reportValidity()) return;

    if (isSignup) {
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
    } else if (!password) {
      setOtpError("Enter your password.");
      return;
    }

    setOtpError("");
    setOtpHint("");
    setHideActionError(true);
    setAuthRedirectPrompt(null);
    setOtpSending(true);
    try {
      const endpoint = isSignup ? "/api/auth/email-otp" : "/api/auth/login-otp";
      const fp = isSignup ? (deviceFingerprint || (await getBrowserDeviceFingerprint())) : "";
      if (fp && fp !== deviceFingerprint) setDeviceFingerprint(fp);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(fp ? { "x-myco-device-fp": fp } : {}),
        },
        body: JSON.stringify(
          isSignup
            ? { email, ...(fp ? { deviceFingerprint: fp } : {}) }
            : { email, password }
        ),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
        challengeToken?: string;
        devPreviewCode?: string;
        message?: string;
      };
      if (!response.ok || !result.ok || !result.challengeToken) {
        setOtpError(result.error || "Unable to send verification code. Please try again.");
        if (result.code === "ACCOUNT_NOT_FOUND") {
          setAuthRedirectPrompt("signup");
        } else if (result.code === "SOCIAL_SIGNIN_ACCOUNT") {
          setAuthRedirectPrompt("google");
        } else if (isSignup && response.status === 409 && result.code !== "DEVICE_TRIAL_ALREADY_USED") {
          setAuthRedirectPrompt("login");
        }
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

  function validateStrongPassword(candidate: string): string | null {
    if (candidate.length < 8) return "Use at least 8 characters for your password.";
    if (!/[A-Z]/.test(candidate)) return "Include at least one uppercase letter in your password.";
    if (!/[\p{P}\p{S}]/u.test(candidate)) return "Include at least one special character in your password.";
    if (new TextEncoder().encode(candidate).length > 72) return "Your password is too long. Use fewer characters and try again.";
    return null;
  }

  async function handleSendResetOtp() {
    if (!configured || resetLoading) return;
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setResetError("Enter your email address first.");
      return;
    }
    setResetError("");
    setResetHint("");
    setResetOAuthPrompt(null);
    setResetLoading(true);
    try {
      const response = await fetch("/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        code?: string;
        providerLabel?: string;
        error?: string;
        challengeToken?: string;
        devPreviewCode?: string;
        message?: string;
      };
      if (!response.ok || !result.ok || !result.challengeToken) {
        setResetError(result.error || "Could not send password reset code.");
        if (result.code === "SOCIAL_SIGNIN_ACCOUNT") {
          setResetOAuthPrompt(result.providerLabel?.toLowerCase().includes("github") ? "github" : "google");
        } else if (result.code === "ACCOUNT_NOT_FOUND") {
          setResetOAuthPrompt("both");
        }
        return;
      }
      setResetChallengeToken(result.challengeToken);
      setResetOtpSent(true);
      setResetHint(
        result.devPreviewCode
          ? `Local dev OTP: ${result.devPreviewCode} (valid for 10 minutes)`
          : result.message || `Enter the 6-digit verification code sent to ${cleanEmail}.`
      );
    } catch {
      setResetError("Network error while sending reset code. Please try again.");
    } finally {
      setResetLoading(false);
    }
  }

  async function handleCompletePasswordReset(event: React.FormEvent) {
    event.preventDefault();
    if (!configured || resetLoading) return;
    setResetError("");

    if (!/^\d{6}$/.test(resetOtpCode.trim())) {
      setResetError("Enter the 6-digit verification code sent to your email.");
      return;
    }
    const pwdErr = validateStrongPassword(resetNewPassword);
    if (pwdErr) {
      setResetError(pwdErr);
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError("Passwords do not match.");
      return;
    }

    setResetLoading(true);
    try {
      const response = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          otpCode: resetOtpCode.trim(),
          newPassword: resetNewPassword,
          ...(resetChallengeToken ? { challengeToken: resetChallengeToken } : {}),
        }),
      });
      const result = (await response.json()) as { ok?: boolean; error?: string; message?: string };
      if (!response.ok || !result.ok) {
        setResetError(result.error || "Unable to update password. Please check the code and try again.");
        return;
      }
      setForgotMode(false);
      setResetOtpSent(false);
      setResetChallengeToken("");
      setResetOtpCode("");
      setResetNewPassword("");
      setResetConfirmPassword("");
      setResetHint("");
      setPassword("");
      setResetSuccessMessage(result.message || "Password updated. Sign in with your new password.");
    } catch {
      setResetError("Network error while resetting password. Please try again.");
    } finally {
      setResetLoading(false);
    }
  }

  return (
    <>
      <h1 id="account-heading">
        {pendingOAuth
          ? "Verify your email"
          : forgotMode
          ? "Reset your password"
          : isSignup
          ? "Create your Myco account"
          : "Sign in to Myco"}
      </h1>
      <p className={styles.intro}>
        {pendingOAuth
          ? `Enter the 6-digit verification code sent to ${pendingOAuth.email}.`
          : forgotMode
          ? (resetOtpSent
            ? `Enter the 6-digit verification code sent to ${email.trim()} and choose a new password.`
            : "Enter your account email to receive a 6-digit verification code.")
          : isSignup
          ? "Get started with Myco PR Review."
          : "Enter your email or sign in with Google."}
      </p>
      {!forgotMode && firebaseEnabled && (
        <div className={styles.oauthSection}>
          {!forgotMode && !pendingOAuth && (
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
          {oauthRedirectPrompt === "signup" && (
            <div style={{ display: "flex", gap: "10px", fontSize: "13px", marginTop: "6px" }}>
              <Link href={accountPath("/signup", intent)} style={{ color: "var(--blue)", fontWeight: 600 }}>
                Create an account →
              </Link>
            </div>
          )}
          {oauthRedirectPrompt === "login" && (
            <div style={{ display: "flex", gap: "10px", fontSize: "13px", marginTop: "6px" }}>
              <Link href={accountPath("/login", intent)} style={{ color: "var(--blue)", fontWeight: 600 }}>
                Sign in instead →
              </Link>
            </div>
          )}
          {!pendingOAuth && <div className={styles.oauthDivider}><span>or continue with email</span></div>}
        </div>
      )}
      {forgotMode && !pendingOAuth && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            if (!resetOtpSent) {
              event.preventDefault();
              void handleSendResetOtp();
              return;
            }
            void handleCompletePasswordReset(event);
          }}
        >
          <div className={styles.field}>
            <label htmlFor="resetEmail">Account email <span className={styles.required} aria-hidden="true">*</span></label>
            <input
              id="resetEmail"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={254}
              readOnly={resetOtpSent}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (resetError) setResetError("");
              }}
            />
          </div>

          {resetOtpSent && (
            <>
              <div className={styles.field}>
                <label htmlFor="resetOtpCode">6-digit verification code <span className={styles.required} aria-hidden="true">*</span></label>
                <input
                  id="resetOtpCode"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  placeholder="Enter 6-digit OTP"
                  value={resetOtpCode}
                  onChange={(event) => {
                    setResetOtpCode(event.target.value.replace(/\D+/g, "").slice(0, 6));
                    if (resetError) setResetError("");
                  }}
                />
                {resetHint && <span className={styles.hint}>{resetHint}</span>}
              </div>

              <div className={styles.field}>
                <label htmlFor="resetNewPassword">New password <span className={styles.required} aria-hidden="true">*</span></label>
                <div className={styles.password}>
                  <input
                    id="resetNewPassword"
                    type={resetPasswordVisible ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={resetNewPassword}
                    onChange={(event) => {
                      setResetNewPassword(event.target.value);
                      if (resetError) setResetError("");
                    }}
                  />
                  <button
                    type="button"
                    aria-label={resetPasswordVisible ? "Hide password" : "Show password"}
                    onClick={() => setResetPasswordVisible(!resetPasswordVisible)}
                  >
                    {resetPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <span className={styles.hint}>Use at least 8 characters, including an uppercase letter and a special character.</span>
              </div>

              <div className={styles.field}>
                <label htmlFor="resetConfirmPassword">Confirm new password <span className={styles.required} aria-hidden="true">*</span></label>
                <input
                  id="resetConfirmPassword"
                  type={resetPasswordVisible ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={72}
                  value={resetConfirmPassword}
                  onChange={(event) => {
                    setResetConfirmPassword(event.target.value);
                    if (resetError) setResetError("");
                  }}
                />
              </div>
            </>
          )}

          {resetError && <p className={styles.error} role="alert">{resetError}</p>}
          {(resetOAuthPrompt === "google" || resetOAuthPrompt === "both") && firebaseEnabled && (
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={styles.textButton}
                style={{ color: "var(--blue)", fontWeight: 600 }}
                onClick={() => {
                  setForgotMode(false);
                  setResetError("");
                  setResetOAuthPrompt(null);
                  void handleSocialSignIn("google");
                }}
              >
                Continue with Google →
              </button>
            </div>
          )}

          <button
            className={styles.button}
            type="submit"
            disabled={resetLoading || !configured}
          >
            {resetLoading
              ? (resetOtpSent ? "Updating password…" : "Sending verification code…")
              : (resetOtpSent ? "Reset password" : "Send verification code")}
            <ArrowRight size={17} aria-hidden="true" />
          </button>

          <div style={{ display: "flex", gap: "14px", fontSize: "13px", flexWrap: "wrap" }}>
            {resetOtpSent && (
              <>
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={resetLoading}
                  onClick={() => void handleSendResetOtp()}
                >
                  Resend code
                </button>
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={resetLoading}
                  onClick={() => {
                    setResetOtpSent(false);
                    setResetChallengeToken("");
                    setResetOtpCode("");
                    setResetHint("");
                    setResetError("");
                  }}
                >
                  Change email
                </button>
              </>
            )}
            <button
              type="button"
              className={styles.textButton}
              disabled={resetLoading}
              onClick={() => {
                setForgotMode(false);
                setResetOtpSent(false);
                setResetChallengeToken("");
                setResetOtpCode("");
                setResetNewPassword("");
                setResetConfirmPassword("");
                setResetError("");
                setResetHint("");
                setResetOAuthPrompt(null);
              }}
            >
              Back to sign in
            </button>
          </div>
        </form>
      )}
      {!forgotMode && !pendingOAuth && (
      <form
        ref={formRef}
        action={action}
        className={styles.form}
        onSubmit={(event) => {
          if (!otpStep) {
            event.preventDefault();
            void sendAuthOtp();
            return;
          }
          setHideActionError(false);
          clearWebsiteSessionCache({ notify: false });
        }}
      >
        <input type="hidden" name="intent" value={intent} />
        {isSignup && deviceFingerprint && (
          <input type="hidden" name="deviceFingerprint" value={deviceFingerprint} />
        )}
        {otpChallengeToken && (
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
          <label htmlFor="email">Email <span className={styles.required} aria-hidden="true">*</span></label>
          <input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none"
            spellCheck={false} required maxLength={254}
            value={email} onChange={(event) => {
              const nextEmail = event.target.value;
              setEmail(nextEmail);
              if (otpError) setOtpError("");
              setHideActionError(true);
              if (authRedirectPrompt) setAuthRedirectPrompt(null);
              if (otpStep) {
                setOtpStep(false);
                setOtpChallengeToken("");
                setOtpCode("");
                setOtpHint("");
              }
            }} />
        </div>
        <div className={styles.field}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
            <label htmlFor="password">Password <span className={styles.required} aria-hidden="true">*</span></label>
            {!isSignup && (
              <button
                type="button"
                className={styles.textButton}
                style={{ fontSize: "13px" }}
                onClick={() => {
                  setForgotMode(true);
                  setResetOtpSent(false);
                  setResetChallengeToken("");
                  setResetOtpCode("");
                  setResetNewPassword("");
                  setResetConfirmPassword("");
                  setResetError("");
                  setResetHint("");
                  setResetSuccessMessage("");
                }}
              >
                Forgot password?
              </button>
            )}
          </div>
          <div className={styles.password}>
            <input id="password" name="password" type={passwordVisible ? "text" : "password"}
              autoComplete={isSignup ? "new-password" : "current-password"} required
              minLength={isSignup ? 8 : undefined} maxLength={isSignup ? 72 : 1024}
              value={password} onChange={(event) => {
                setPassword(event.target.value);
                if (otpError) setOtpError("");
                setHideActionError(true);
                if (authRedirectPrompt) setAuthRedirectPrompt(null);
                if (!isSignup && otpStep) {
                  setOtpStep(false);
                  setOtpChallengeToken("");
                  setOtpCode("");
                  setOtpHint("");
                }
              }}
              aria-describedby={isSignup ? "password-hint" : undefined} />
            <button type="button" aria-label={passwordVisible ? "Hide password" : "Show password"}
              onClick={() => setPasswordVisible(!passwordVisible)}>
              {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {isSignup && <span id="password-hint" className={styles.hint}>Use at least 8 characters, including an uppercase letter and a special character.</span>}
        </div>
        {otpStep && (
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
              autoFocus
              autoComplete="one-time-code"
              placeholder="Enter 6-digit OTP"
              value={otpCode}
              onChange={(event) => setOtpCode(event.target.value.replace(/\D+/g, "").slice(0, 6))}
            />
            {otpHint && <span className={styles.hint}>{otpHint}</span>}
            <div style={{ display: "flex", gap: "14px", fontSize: "13px", marginTop: "4px" }}>
              <button type="button" className={styles.textButton} disabled={otpSending || pending} onClick={() => void sendAuthOtp()}>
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
                  setHideActionError(true);
                }}
              >
                Change email
              </button>
            </div>
          </div>
        )}
        {resetSuccessMessage && !forgotMode && !isSignup && (
          <p className={styles.hint} role="status" style={{ color: "#7fe3c3" }}>{resetSuccessMessage}</p>
        )}
        {(otpError || (!hideActionError && state.error)) && <p className={styles.error} role="alert">{otpError || state.error}</p>}
        {authRedirectPrompt === "signup" && (
          <div style={{ display: "flex", gap: "10px", fontSize: "13px" }}>
            <Link href={accountPath("/signup", intent)} style={{ color: "var(--blue)", fontWeight: 600 }}>
              Create an account →
            </Link>
          </div>
        )}
        {authRedirectPrompt === "login" && (
          <div style={{ display: "flex", gap: "10px", fontSize: "13px" }}>
            <Link href={accountPath("/login", intent)} style={{ color: "var(--blue)", fontWeight: 600 }}>
              Sign in instead →
            </Link>
          </div>
        )}
        {authRedirectPrompt === "google" && firebaseEnabled && (
          <div style={{ display: "flex", gap: "10px", fontSize: "13px" }}>
            <button
              type="button"
              className={styles.textButton}
              style={{ color: "var(--blue)", fontWeight: 600 }}
              onClick={() => {
                setAuthRedirectPrompt(null);
                setOtpError("");
                void handleSocialSignIn("google");
              }}
            >
              Continue with Google →
            </button>
          </div>
        )}
        {!configured && <p className={styles.notice} id="auth-unavailable">This preview can’t create accounts or sign you in yet.</p>}
        {!otpStep ? (
          <button
            className={styles.button}
            type="button"
            disabled={otpSending || pending || !configured}
            aria-describedby={!configured ? "auth-unavailable" : undefined}
            onClick={() => void sendAuthOtp()}
          >
            {otpSending
              ? "Sending verification code…"
              : isSignup
              ? "Create account"
              : "Sign in"}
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
              ? (isSignup ? "Verifying & creating account…" : "Verifying & signing in…")
              : (isSignup ? "Verify & create account" : "Verify & sign in")}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        )}
        <p className={styles.legalNotice}>
          By continuing, you agree to Myco’s{" "}
          <Link href="/terms/">Terms of Use</Link> and{" "}
          <Link href="/privacy/">Privacy Policy</Link>.
        </p>
      </form>
      )}
      {!forgotMode && !pendingOAuth && (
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
