"use client";

import type { FirebaseApp } from "firebase/app";
import type {
  Auth,
  GithubAuthProvider,
  GoogleAuthProvider,
  User,
} from "firebase/auth";

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export function getFirebaseClientConfig(): FirebaseClientConfig | null {
  const apiKey = (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "").trim();
  const authDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "").trim();
  const projectId = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "").trim();
  const storageBucket = (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "").trim();
  const messagingSenderId = (process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "").trim();
  const appId = (process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "").trim();

  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
  };
}

type FirebaseSdk = {
  appMod: typeof import("firebase/app");
  authMod: typeof import("firebase/auth");
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let sdkPromise: Promise<FirebaseSdk> | null = null;

function loadFirebaseSdk(): Promise<FirebaseSdk> {
  if (!sdkPromise) {
    sdkPromise = Promise.all([import("firebase/app"), import("firebase/auth")]).then(
      ([appMod, authMod]) => ({ appMod, authMod })
    );
  }
  return sdkPromise;
}

export function getFirebaseAuth(): Auth | null {
  return cachedAuth;
}

async function getFirebaseAuthReady(): Promise<{ auth: Auth; authMod: typeof import("firebase/auth") } | null> {
  if (typeof window === "undefined") return null;
  const config = getFirebaseClientConfig();
  if (!config) return null;

  const { appMod, authMod } = await loadFirebaseSdk();
  if (!cachedAuth) {
    cachedApp = appMod.getApps().length > 0 ? appMod.getApp() : appMod.initializeApp(config);
    cachedAuth = authMod.getAuth(cachedApp);
  }
  return { auth: cachedAuth, authMod };
}

export function preloadFirebaseAuth(): void {
  if (typeof window === "undefined") return;
  if (!getFirebaseClientConfig()) return;
  void getFirebaseAuthReady().catch(() => undefined);
}

export function mapFirebaseAuthError(error: unknown): {
  message: string;
  code: string;
  isCancelled: boolean;
} {
  const err = error as { code?: string; message?: string; customData?: { email?: string } } | null;
  const code = typeof err?.code === "string" ? err.code : "auth/unknown";

  switch (code) {
    case "auth/account-exists-with-different-credential": {
      const email = err?.customData?.email ? ` (${err.customData.email})` : "";
      return {
        code,
        isCancelled: false,
        message: `An account already exists with this email${email} using a different sign-in provider. Sign in with your original provider or work email and password.`,
      };
    }
    case "auth/popup-closed-by-user":
      return {
        code,
        isCancelled: true,
        message: "Sign-in window was closed before completing authentication.",
      };
    case "auth/cancelled-popup-request":
      return {
        code,
        isCancelled: true,
        message: "Another sign-in popup request is already in progress.",
      };
    case "auth/popup-blocked":
      return {
        code,
        isCancelled: false,
        message: "Sign-in popup was blocked by your browser. Allow popups for this site and try again.",
      };
    case "auth/network-request-failed":
      return {
        code,
        isCancelled: false,
        message: "Network error while contacting authentication service. Check your connection and try again.",
      };
    case "auth/unauthorized-domain":
      return {
        code,
        isCancelled: false,
        message: "This domain is not authorized in Firebase Authentication settings.",
      };
    case "auth/operation-not-allowed":
      return {
        code,
        isCancelled: false,
        message: "This sign-in provider is not enabled yet in Firebase Console.",
      };
    case "myco/auth-timeout":
      return {
        code,
        isCancelled: false,
        message: "Sign-in took too long to respond. Please check your connection and try again.",
      };
    default:
      return {
        code,
        isCancelled: false,
        message: err?.message || "Unable to complete sign-in. Please try again.",
      };
  }
}

const POPUP_AUTH_TIMEOUT_MS = 90_000;

async function signInWithPopupTimed(
  auth: Auth,
  authMod: typeof import("firebase/auth"),
  provider: GoogleAuthProvider | GithubAuthProvider
) {
  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      authMod.signInWithPopup(auth, provider),
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(Object.assign(new Error("Sign-in took too long to respond."), { code: "myco/auth-timeout" }));
        }, POPUP_AUTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export async function loginWithGoogle(): Promise<{ idToken: string; user: User }> {
  const ready = await getFirebaseAuthReady();
  if (!ready) {
    throw Object.assign(new Error("Google sign-in is not configured."), {
      code: "myco/firebase-not-configured",
    });
  }
  const { auth, authMod } = ready;
  const provider = new authMod.GoogleAuthProvider();
  provider.addScope("profile");
  provider.addScope("email");
  provider.setCustomParameters({ prompt: "select_account" });

  const result = await signInWithPopupTimed(auth, authMod, provider);
  const idToken = await result.user.getIdToken();
  return { idToken, user: result.user };
}

export async function loginWithGitHub(): Promise<{ idToken: string; user: User }> {
  const ready = await getFirebaseAuthReady();
  if (!ready) {
    throw Object.assign(new Error("GitHub sign-in is not configured."), {
      code: "myco/firebase-not-configured",
    });
  }
  const { auth, authMod } = ready;
  const provider = new authMod.GithubAuthProvider();
  provider.addScope("read:user");
  provider.addScope("user:email");

  const result = await signInWithPopupTimed(auth, authMod, provider);
  const idToken = await result.user.getIdToken();
  return { idToken, user: result.user };
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  void getFirebaseAuthReady().then((ready) => {
    if (cancelled) return;
    if (!ready) {
      callback(null);
      return;
    }
    unsub = ready.authMod.onAuthStateChanged(ready.auth, callback);
  }).catch(() => {
    if (!cancelled) callback(null);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export async function logoutFirebase(): Promise<void> {
  const ready = await getFirebaseAuthReady();
  if (!ready) return;
  try {
    await ready.authMod.signOut(ready.auth);
  } catch {
    // Ignore client cleanup errors during sign-out
  }
}
