import { randomUUID } from "node:crypto";
import { getDownloadURL } from "firebase-admin/storage";
import { getAdminStorage, getFirebaseStorageBucketName } from "@/lib/firebase/admin";

export interface StoredPublicImage {
  url: string;
  pathname: string;
  contentType: string;
}

export async function storePublicImage(
  pathname: string,
  bytes: Buffer,
  contentType: string
): Promise<StoredPublicImage> {
  const file = getAdminStorage().bucket(getFirebaseStorageBucketName()).file(pathname);
  await file.save(bytes, {
    resumable: false,
    metadata: {
      contentType,
      cacheControl: "public, max-age=31536000, immutable",
      metadata: { firebaseStorageDownloadTokens: randomUUID() },
    },
  });

  return { url: await getDownloadURL(file), pathname, contentType };
}
