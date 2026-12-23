import { getApp, getApps, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { firebaseConfig } from "./firebase-config.public";

// Migration-only auth adapter. Existing application screens are not switched
// until every Appwrite-backed data module has a compatible Worker endpoint.
if (!firebaseConfig.apiKey || !firebaseConfig.appId || !firebaseConfig.projectId) {
  // Keep module import safe during static builds; fail only when auth is invoked.
}
const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);

function assertFirebaseClientConfigured(): void {
  if (!firebaseConfig.apiKey || !firebaseConfig.appId || !firebaseConfig.projectId) {
    throw new Error("Firebase browser configuration has not been generated for SANAD yet.");
  }
}

export function observeFirebaseUser(callback: (user: User | null) => void) {
  assertFirebaseClientConfigured();
  return onAuthStateChanged(firebaseAuth, callback);
}

export async function registerFirebaseUser(email: string, password: string, displayName?: string): Promise<User> {
  assertFirebaseClientConfigured();
  const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
  const name = String(displayName || "").trim().slice(0, 80);
  if (name) await updateProfile(credential.user, { displayName: name });
  return credential.user;
}

export async function loginFirebaseUser(email: string, password: string): Promise<User> {
  assertFirebaseClientConfigured();
  const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  return credential.user;
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  assertFirebaseClientConfigured();
  await sendPasswordResetEmail(firebaseAuth, email.trim());
}

export async function logoutFirebaseUser(): Promise<void> {
  await signOut(firebaseAuth);
}

export async function getFirebaseAccessToken(forceRefresh = false): Promise<string | null> {
  const user = firebaseAuth.currentUser;
  return user ? user.getIdToken(forceRefresh) : null;
}
