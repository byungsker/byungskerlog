import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  getFirestoreDistinctPostViewCounts,
  getFirestoreDistinctPostViewStats,
  getFirestoreDistinctPostViewWindowStats,
  getFirestoreDistinctVisitorCounts,
} from "@/lib/firebase/firestore-analytics";

export interface PostViewDateRange {
  gte: Date;
  lt: Date;
}

export interface DistinctPostViewCount {
  postId: string;
  count: number;
}

export interface DistinctPostViewStats {
  postId: string;
  totalViews: number;
  dailyViews: number;
}

export interface DistinctPostViewWindowStats {
  totalViews: number;
  dailyViews: number;
  weeklyViews: number;
  monthlyViews: number;
}

export async function getDistinctPostViewCounts(
  postIds: string[],
  dateRange?: PostViewDateRange
): Promise<DistinctPostViewCount[]> {
  return getFirestoreDistinctPostViewCounts(getAdminFirestore(), postIds, dateRange);
}

export async function getDistinctPostViewStats(
  postIds: string[],
  dailyRange: PostViewDateRange
): Promise<DistinctPostViewStats[]> {
  return getFirestoreDistinctPostViewStats(getAdminFirestore(), postIds, dailyRange);
}

export async function getDistinctPostViewWindowStats(
  postId: string,
  since: { daily: Date; weekly: Date; monthly: Date }
): Promise<DistinctPostViewWindowStats> {
  return getFirestoreDistinctPostViewWindowStats(getAdminFirestore(), postId, since);
}

export async function getDistinctVisitorCounts(dateRange?: PostViewDateRange): Promise<number> {
  return getFirestoreDistinctVisitorCounts(getAdminFirestore(), dateRange);
}
