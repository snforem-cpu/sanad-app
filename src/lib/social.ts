"use client";
import { sanadApi } from "@/lib/sanad-runtime";
import { normalizeUsername, validateUsername } from "@/lib/username-rules";
import { validateSocialPostFiles } from "@/lib/social-post-rules";
import { validateProfileImage } from "@/lib/profile-media-rules";
export { normalizeUsername, validateUsername } from "@/lib/username-rules";

export type SocialComment = {
  $id: string; postId: string; ownerId: string; ownerName: string;
  ownerType: string; body: string; createdAt: string;
};
export type SocialPost = {
  $id: string; $createdAt?: string; $updatedAt?: string | null;
  ownerId: string; ownerName: string; ownerType: string; body: string;
  mediaId: string; mediaType: string; mediaKeys?: string; createdAt: string;
  ownerCity?: string; sharedPostId?: string; sharedOriginal?: SocialPost | null;
  likes?: number;
};
export type MemberProfile = {
  $id: string; userId: string; username: string; displayName: string; bio: string;
  city: string; interests: string; website: string; avatarId: string; coverId: string;
  phone?: string; email?: string; pinnedPostId?: string;
};
export type SearchMember = Pick<MemberProfile, "$id" | "userId" | "username" | "displayName" | "bio" | "city" | "avatarId">;

type ApiPostList = { posts?: SocialPost[] };
type ApiProfile = { profile?: MemberProfile | null };

async function currentIdentity() {
  const result = await sanadApi.session() as { identity?: { $id: string; name?: string; email?: string } };
  if (!result.identity?.$id) throw new Error("يرجى تسجيل الدخول أولاً.");
  return result.identity;
}
export async function currentSocialUser() {
  const identity = await currentIdentity();
  return { $id: identity.$id, name: identity.name || "عضو سند", email: identity.email || "" };
}

export async function listSocialPosts(): Promise<SocialPost[]> {
  const rows: SocialPost[] = [];
  for (let offset = 0; offset < 5000; offset += 50) {
    const result = await sanadApi.listSocialPosts({ limit: 50, offset }) as ApiPostList;
    const page = result.posts || [];
    rows.push(...page);
    if (page.length < 50) break;
  }
  return rows;
}

async function uploadMediaFiles(files: File[], purpose: "post" | "avatar" | "cover"): Promise<string[]> {
  const intents: string[] = [];
  for (const file of files) {
    const signed = await sanadApi.createMediaUploadIntent({ purpose, contentType: file.type, sizeBytes: file.size }) as { intentId?: string; uploadUrl?: string };
    if (!signed.intentId || !signed.uploadUrl) throw new Error("لم يتم استلام بيانات رفع الصورة.");
    await sanadApi.uploadMedia(signed.uploadUrl, file);
    intents.push(signed.intentId);
  }
  return intents;
}

export async function createSocialPost(body: string, files: File[] = []): Promise<SocialPost> {
  validateSocialPostFiles(files);
  const mediaIntentIds = await uploadMediaFiles(files, "post");
  const result = await sanadApi.createSocialPost(body.trim(), mediaIntentIds) as { post?: SocialPost };
  if (!result.post) throw new Error("لم تصل استجابة صحيحة من خدمة المنشورات.");
  return result.post;
}
export async function shareSocialPost(postId: string, caption = ""): Promise<SocialPost> {
  const result = await sanadApi.shareSocialPost(postId, caption.trim()) as { post?: SocialPost };
  if (!result.post) throw new Error("تعذرت مشاركة المنشور.");
  return result.post;
}
export async function setPinnedSocialPost(postId: string) {
  return sanadApi.setPinnedSocialPost(postId);
}
export async function updateSocialPost(postId: string, body: string): Promise<SocialPost> {
  const result = await sanadApi.updateSocialPost(postId, body.trim()) as { post?: SocialPost };
  if (!result.post) throw new Error("تعذر تحديث المنشور.");
  return result.post;
}
export async function deleteSocialPost(postId: string): Promise<void> {
  await sanadApi.deleteSocialPost(postId);
}

export function socialMediaUrl(fileId: string): string {
  const base = process.env.NEXT_PUBLIC_SANAD_API_URL || "";
  if (!base || !fileId) return "";
  try {
    const url = new URL("/api/v1/media/content", base);
    url.searchParams.set("key", fileId);
    return url.toString();
  } catch {
    return "";
  }
}

export async function getSocialCounts(postIds: string[]) {
  const out: Record<string, { likes: number; liked: boolean; comments: number; shares: number; activityAt: string }> = {};
  for (const id of postIds) out[id] = { likes: 0, liked: false, comments: 0, shares: 0, activityAt: "" };
  for (let i = 0; i < postIds.length; i += 50) {
    const batch = postIds.slice(i, i + 50);
    const result = await sanadApi.getSocialCounts(batch) as { counts?: typeof out };
    Object.assign(out, result.counts || {});
  }
  return out;
}
export async function toggleSocialLike(postId: string): Promise<void> {
  await sanadApi.toggleSocialLike(postId);
}
export async function toggleSocialFollow(ownerId: string): Promise<void> {
  await sanadApi.toggleSocialFollow(ownerId);
}
export async function getSocialFollowState(ownerId: string) {
  const result = await sanadApi.getSocialFollowState(ownerId) as { followers: number; following: number; isFollowing: boolean };
  return result;
}
export async function listSocialFollowMembers(ownerId: string, kind: "followers" | "following" = "followers") {
  const result = await sanadApi.listSocialFollowMembers(ownerId, kind) as { members?: Array<{ userId: string; username: string; displayName: string; bio: string; city: string; avatarId: string }> };
  return (result.members || []).map(profile => ({ userId: profile.userId, profile: { ...profile, $id: profile.userId, interests: "", website: "", coverId: "" } }));
}
export async function listSocialComments(postId: string): Promise<SocialComment[]> {
  const result = await sanadApi.listSocialComments(postId) as { comments?: SocialComment[] };
  return result.comments || [];
}
export async function addSocialComment(postId: string, body: string): Promise<SocialComment> {
  const result = await sanadApi.addSocialComment(postId, body.trim()) as { comment?: SocialComment };
  if (!result.comment) throw new Error("تعذر إضافة التعليق.");
  return result.comment;
}

export async function getMemberProfile(userId: string): Promise<MemberProfile | null> {
  try {
    let currentId = "";
    try {
      const session = await sanadApi.session() as { identity?: { $id?: string } };
      currentId = session.identity?.$id || "";
    } catch { /* public profile lookup remains available while signed out */ }
    const result = (currentId && currentId === userId
      ? await sanadApi.getMyProfile()
      : await sanadApi.getProfile(userId)) as ApiProfile;
    return result.profile || null;
  } catch { return null; }
}
export async function getMemberProfileByUsername(username: string): Promise<MemberProfile | null> {
  const normalized = normalizeUsername(username);
  if (!validateUsername(normalized)) return null;
  try {
    const result = await sanadApi.getProfileByUsername(normalized) as ApiProfile;
    const profile = result.profile;
    return profile?.userId ? await getMemberProfile(profile.userId) : null;
  } catch { return null; }
}
export async function checkMemberUsernameAvailability(username: string, currentUserId: string): Promise<boolean> {
  void currentUserId;
  const normalized = normalizeUsername(username);
  if (!validateUsername(normalized)) return false;
  try {
    const result = await sanadApi.checkUsername(normalized) as { valid?: boolean; available?: boolean };
    return Boolean(result.valid && result.available);
  } catch { return false; }
}
export async function saveMemberProfile(input: {
  username?: string; displayName: string; bio: string; city: string;
  interests: string; website: string; phone?: string; email?: string;
}): Promise<MemberProfile> {
  const username = normalizeUsername(input.username || "");
  if (!validateUsername(username)) throw new Error("اسم المستخدم يجب أن يبدأ بحرف إنجليزي، ويحتوي على 3 إلى 24 حرفاً أو رقماً أو شرطة سفلية فقط.");
  await sanadApi.updateProfile({
    username,
    displayName: input.displayName.trim().slice(0, 80),
    bio: input.bio.trim().slice(0, 500),
    city: input.city.trim().slice(0, 100),
    interests: input.interests.trim().slice(0, 500),
    website: input.website.trim().slice(0, 200),
    phone: (input.phone || "").trim().slice(0, 30),
    email: (input.email || "").trim().slice(0, 254),
  });
  const saved = await sanadApi.getMyProfile() as ApiProfile;
  if (!saved.profile) throw new Error("تعذر حفظ الملف الشخصي.");
  return saved.profile;
}
export async function uploadProfileImage(kind: "avatar" | "cover", file: File): Promise<string> {
  validateProfileImage(file);
  const identity = await currentIdentity();
  if (!(await getMemberProfile(identity.$id))) {
    await saveMemberProfile({ username: "member_" + identity.$id.slice(0, 8), displayName: identity.name || "عضو سند", bio: "", city: "", interests: "", website: "" });
  }
  const [intentId] = await uploadMediaFiles([file], kind);
  if (kind === "avatar") await sanadApi.attachAvatar(intentId);
  else await sanadApi.attachCover(intentId);
  const profile = await currentIdentity();
  const saved = await getMemberProfile(profile.$id);
  return kind === "avatar" ? saved?.avatarId || "" : saved?.coverId || "";
}
export async function listMemberPosts(userId: string): Promise<SocialPost[]> {
  const rows: SocialPost[] = [];
  for (let offset = 0; offset < 5000; offset += 50) {
    const result = await sanadApi.listSocialPosts({ ownerId: userId, limit: 50, offset }) as ApiPostList;
    const page = result.posts || [];
    rows.push(...page);
    if (page.length < 50) break;
  }
  return rows;
}
export async function listMemberListings(userId: string) {
  const rows: Array<Record<string, unknown>> = [];
  for (let offset = 0; offset < 5000; offset += 50) {
    const result = await sanadApi.listListings({ ownerId: userId, limit: 50, offset }) as { listings?: Array<Record<string, unknown>> };
    const page = result.listings || [];
    rows.push(...page);
    if (page.length < 50) break;
  }
  return rows;
}
export async function listMemberReplies(userId: string) {
  const result = await sanadApi.listMemberReplies(userId) as { replies?: Array<Record<string, unknown>> };
  return result.replies || [];
}
export async function searchMemberProfiles(term: string): Promise<SearchMember[]> {
  const needle = term.trim();
  if (!needle) return [];
  const result = await sanadApi.search(needle, "users") as { users?: Array<Omit<SearchMember, "$id">> };
  return (result.users || []).map(member => ({ ...member, $id: member.userId }));
}
