import { getApp, getApps, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from "firebase/auth";
import { firebaseConfig } from "./firebase-config.public";
import { createSanadApiClient } from "./sanad-api";

// Migration-only auth adapter. It supplies Firebase ID tokens to the provider-neutral API client.
// Existing application screens are not switched until every Appwrite-backed data module has a compatible Worker endpoint.
let authInstance: Auth | null = null;

function getFirebaseAuth(): Auth {
  if (!firebaseConfig.apiKey || !firebaseConfig.appId || !firebaseConfig.projectId) {
    throw new Error("Firebase browser configuration has not been generated for SANAD yet.");
  }
  if (!authInstance) {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    authInstance = getAuth(app);
  }
  return authInstance;
}

export function observeFirebaseUser(callback: (user: User | null) => void) {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}

export function getFirebaseCurrentUser(): User | null {
  return getFirebaseAuth().currentUser;
}

export function waitForFirebaseUser(): Promise<User | null> {
  return new Promise((resolve) => {
    let unsubscribe: (() => void) | undefined;
    unsubscribe = onAuthStateChanged(getFirebaseAuth(), (user) => {
      unsubscribe?.();
      resolve(user);
    }, () => {
      unsubscribe?.();
      resolve(null);
    });
  });
}

export async function registerFirebaseUser(email: string, password: string, displayName?: string): Promise<User> {
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const name = String(displayName || "").trim().slice(0, 80);
  if (name) await updateProfile(credential.user, { displayName: name });
  return credential.user;
}

export async function loginFirebaseUser(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
  return credential.user;
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getFirebaseAuth(), email.trim());
}

export async function logoutFirebaseUser(): Promise<void> {
  await signOut(getFirebaseAuth());
}

export async function getFirebaseAccessToken(forceRefresh = false): Promise<string | null> {
  try {
    const user = getFirebaseAuth().currentUser;
    return user ? await user.getIdToken(forceRefresh) : null;
  } catch {
    return null;
  }
}

export function createFirebaseAuthenticatedSanadApiClient(baseUrl: string) {
  return createSanadApiClient({ baseUrl, getAccessToken: getFirebaseAccessToken });
}
