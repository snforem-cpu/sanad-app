"use client";
import { sanadApi } from "@/lib/sanad-runtime";

type EventItem = { at: string; kind: "content" | "engagement" | "views"; label: string };
export type ViewSourceInsight = { source: string; label: string; views: number; reach: number };
export type InsightContent = { id: string; title: string; type: "منشور" | "سؤال" | "طلب" | "عرض"; createdAt: string; likes: number; comments: number; shares: number; replies: number; views: number; reach: number; engagement: number };
export type MemberInsights = {
  followers: number; following: number; posts: number; questions: number; listings: number; repliesWritten: number;
  likesReceived: number; commentsReceived: number; sharesReceived: number; listingLikes: number;
  answersReceived: number; questionFollowers: number; replyLikes: number; replyEndorsements: number;
  engagementTotal: number; viewsTotal: number; reachTotal: number; postViews: number; listingViews: number;
  events: EventItem[]; topContent: InsightContent[]; sourceBreakdown: ViewSourceInsight[]; generatedAt: string;
};

export async function getMemberInsights(): Promise<MemberInsights> {
  const result = await sanadApi.getMemberInsights() as { insights?: MemberInsights };
  if (!result.insights) throw new Error("تعذر تحميل إحصاءات حسابك حالياً.");
  return result.insights;
}
