import { NextResponse } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicTagList } from "@/lib/firebase/firestore-content";

export async function GET() {
  try {
    return NextResponse.json(await getFirestorePublicTagList(getAdminFirestore()));
  } catch (error) {
    console.error("Error fetching tags:", error);
    return NextResponse.json({ error: "Failed to fetch tags" }, { status: 500 });
  }
}
