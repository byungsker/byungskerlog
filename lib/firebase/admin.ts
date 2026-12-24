import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage, type Storage } from "firebase-admin/storage";

const APP_NAME = "byungskerlog-firestore";

let firestore: Firestore | undefined;
let auth: Auth | undefined;
let storage: Storage | undefined;

function getFirebaseProjectId(): string {
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT;
  if (projectId) return projectId;
  if (process.env.FIRESTORE_EMULATOR_HOST) return "demo-byungskerlog-firestore";
  throw new Error("FIREBASE_PROJECT_ID must be set before using Firestore.");
}

function getOrCreateAdminApp(): App {
  const existing = getApps().find((app) => app.name === APP_NAME);
  if (existing) return existing;

  const projectId = getFirebaseProjectId();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (clientEmail && privateKey) {
    return initializeApp(
      {
        credential: cert({ projectId, clientEmail, privateKey }),
        projectId,
      },
      APP_NAME
    );
  }

  if (process.env.FIRESTORE_EMULATOR_HOST) {
    return initializeApp({ projectId }, APP_NAME);
  }

  return initializeApp({ credential: applicationDefault(), projectId }, APP_NAME);
}

export function isFirestoreAnalyticsEnabled(): boolean {
  const backend = process.env.FIRESTORE_ANALYTICS_BACKEND ?? "prisma";
  if (backend !== "prisma" && backend !== "firestore") {
    throw new Error("FIRESTORE_ANALYTICS_BACKEND must be prisma or firestore.");
  }
  return backend === "firestore";
}

export function isFirestoreContentBackendEnabled(): boolean {
  const backend = process.env.FIRESTORE_CONTENT_BACKEND ?? "prisma";
  if (backend !== "prisma" && backend !== "firestore") {
    throw new Error("FIRESTORE_CONTENT_BACKEND must be prisma or firestore.");
  }
  if (backend === "firestore" && !isFirestoreContentSyncEnabled()) {
    throw new Error("FIRESTORE_CONTENT_SYNC_ENABLED=true is required when Firestore serves public content.");
  }
  return backend === "firestore";
}

export function isFirestoreContentSyncEnabled(): boolean {
  const enabled = process.env.FIRESTORE_CONTENT_SYNC_ENABLED ?? "false";
  if (enabled !== "true" && enabled !== "false") {
    throw new Error("FIRESTORE_CONTENT_SYNC_ENABLED must be true or false.");
  }
  return enabled === "true";
}

export function getAdminFirestore(): Firestore {
  if (!firestore) firestore = getFirestore(getOrCreateAdminApp());
  return firestore;
}

export function getAdminAuth(): Auth {
  if (!auth) auth = getAuth(getOrCreateAdminApp());
  return auth;
}

export function getAdminStorage(): Storage {
  if (!storage) storage = getStorage(getOrCreateAdminApp());
  return storage;
}

export function getFirebaseStorageBucketName(): string {
  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  return bucketName || `${getFirebaseProjectId()}.firebasestorage.app`;
}
