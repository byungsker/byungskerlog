import "client-only";
import { getApp, getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";

const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;

export const firebaseClientApp =
  apiKey && projectId && appId
    ? getApps().some((app) => app.name === "byungskerlog-web")
      ? getApp("byungskerlog-web")
      : initializeApp(
          {
            apiKey,
            projectId,
            appId,
            authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
            storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
          },
          "byungskerlog-web"
        )
    : null;

export const firebaseClientAuth = firebaseClientApp ? getAuth(firebaseClientApp) : null;

const authEmulatorHost = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
if (firebaseClientAuth && authEmulatorHost) {
  connectAuthEmulator(firebaseClientAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
}
