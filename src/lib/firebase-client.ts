import { getApp, getApps, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { firebaseConfig } from "./firebase-config.public";
import { createSanadApiClient } from "./sanad-api";

// Firebase is the sole identity provider. Every application data module uses the authenticated SANAD Worker API client.
// Production browser regression marker: verify the token-restoration fix end to end.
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
    const unsubscribe = onAuthStateChanged(getFirebaseAuth(), (user) => {
      unsubscribe();
      resolve(user);
    }, () => {
      unsubscribe();
      resolve(null);
    });
  });
}

export async function registerFirebaseUser(email: string, password: string, displayName?: string): Promise<User> {
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  // Keep signup to one Firebase round-trip. The display name is saved to the
  // SANAD profile immediately after the authenticated API session is verified.
  void displayName;
  return credential.user;
}

export async function deleteFirebaseUser(user: User): Promise<void> {
  await deleteUser(user);
  await signOut(getFirebaseAuth());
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
    const auth = getFirebaseAuth();
    // Firebase may still be restoring its persisted auth state immediately after
    // account creation or a page load. Wait for the authoritative observer result
    // rather than sending an unauthenticated SANAD request while currentUser is null.
    const user = auth.currentUser || await waitForFirebaseUser();
    if (!user) return null;
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export function createFirebaseAuthenticatedSanadApiClient(baseUrl: string, fallbackBaseUrls: string[] = []) {
  return createSanadApiClient({ baseUrl, fallbackBaseUrls, getAccessToken: getFirebaseAccessToken });
}
