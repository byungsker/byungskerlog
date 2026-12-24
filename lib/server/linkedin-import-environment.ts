import path from "node:path";

export const LINKEDIN_IMPORT_ENV_FILE = ".env.local";

export function resolveLinkedInImportEnv(envFile = process.env.LINKEDIN_IMPORT_ENV) {
  if (envFile && envFile !== LINKEDIN_IMPORT_ENV_FILE) {
    throw new Error(`LinkedIn import is Firebase-only and requires ${LINKEDIN_IMPORT_ENV_FILE}`);
  }
  return path.resolve(process.cwd(), LINKEDIN_IMPORT_ENV_FILE);
}

export function assertFirebaseImportProject(projectId = process.env.FIREBASE_PROJECT_ID) {
  if (typeof projectId === "string" && projectId.trim().length > 0) return projectId.trim();
  throw new Error("LinkedIn import requires FIREBASE_PROJECT_ID in the local environment.");
}
