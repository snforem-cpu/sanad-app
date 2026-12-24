export type ListingKind = "request" | "offer";
export type PostType = "request" | "offer" | "question";
export type Listing = { id:string; ownerId?:string; ownerName?:string; kind:ListingKind; postType?:PostType; title:string; description:string; category:string; skills:string[]; city:string; remote:boolean; availability:string; terms:string; createdAt:string; status?:"open"|"completed" };
export type Match = { listing:Listing; score:number; reasons:string[] };

export type MatchingContext = {
  following: Set<string>;
  engagedListings: Set<string>;
  behaviorTopicWeights: Map<string, number>;
};

const norm = (value:string) => value.trim().toLocaleLowerCase("ar").replace(/[ًٌٍَُِّْـ]/g, "");
function contentTopics(listing:Listing):string[] {
  return [listing.title, listing.description, listing.category]
    .join(" ").toLocaleLowerCase("ar")
    .match(/[\p{L}\p{N}]+/gu)?.map(norm).filter(word => word.length > 2) || [];
}
function topicAffinity(listing:Listing, context?:MatchingContext|null):number {
  if (!context?.behaviorTopicWeights.size) return 0;
  const topics = [...new Set(contentTopics(listing))];
  if (!topics.length) return 0;
  const weight = topics.reduce((sum, topic) => sum + (context.behaviorTopicWeights.get(topic) || 0), 0);
  return Math.min(1, weight / (topics.length * 8));
}

/**
 * Matches requests with offers using structured location compatibility and
 * the member's own follow/open/engagement history. Free-text skills are
 * deliberately excluded because members describe the same work differently.
 */
export function rankMatches(source:Listing, candidates:Listing[], context?:MatchingContext|null):Match[] {
  return candidates
    .filter(item => (item.postType ?? item.kind) !== "question" && item.kind !== source.kind && item.id !== source.id)
    .map(listing => {
      const reasons:string[] = [];
      const sourceCity = (source.city || "").trim();
      const listingCity = (listing.city || "").trim();
      const sameCity = !!sourceCity && !!listingCity && norm(sourceCity) === norm(listingCity);
      const mutualRemote = source.remote === true && listing.remote === true;
      // Different known cities require both sides to accept remote delivery.
      if (sourceCity && listingCity && !sameCity && !mutualRemote) return null;

      let score = 0;
      let weight = 0;
      let locationFit = 0.5;
      if (sourceCity && listingCity) locationFit = sameCity ? 1 : 0.9;
      else if (mutualRemote) locationFit = 0.85;
      score += locationFit * 55;
      weight += 55;
      if (sameCity) reasons.push("نفس المدينة");
      else if (mutualRemote) reasons.push("كلا الطرفين يقبلان العمل عن بُعد");
      else reasons.push("الموقع غير محدد بالكامل");

      if (source.category && listing.category) {
        if (norm(source.category) === norm(listing.category)) {
          score += 5;
          reasons.push("نفس مجال المساهمة");
        }
        weight += 5;
      }

      if (context) {
        const followsOwner = !!listing.ownerId && context.following.has(listing.ownerId);
        const engagedListing = context.engagedListings.has(listing.id);
        if (followsOwner) { score += 15; reasons.push("تتابع صاحب المساهمة"); }
        if (engagedListing) { score += 15; reasons.push("سبق أن شاهدت أو تفاعلت مع هذه المساهمة"); }
        weight += 30;

        if (context.behaviorTopicWeights.size) {
          const affinity = topicAffinity(listing, context);
          score += affinity * 10;
          weight += 10;
          if (affinity >= 0.2) reasons.push("يتوافق مع ما تتابعه وتشاهده وتتفاعل معه");
        }
      }

      return { listing, score: weight ? Math.round(score / weight * 100) : 0, reasons };
    })
    .filter((item): item is Match => item !== null && item.score >= 20)
    .sort((a,b) => b.score - a.score);
}

export type MemberMatchProfile = { city?:string };
export function rankProfileMatches(profile:MemberMatchProfile, candidates:Listing[], context?:MatchingContext|null):Match[] {
  return candidates.map(listing => {
    const reasons:string[] = [];
    let score = 0;
    let weight = 0;
    if (profile.city && listing.city) {
      const local = norm(profile.city) === norm(listing.city);
      score += (local ? 1 : listing.remote ? 0.7 : 0) * 65;
      weight += 65;
      if (local) reasons.push("في مدينتك");
      else if (listing.remote) reasons.push("متاح عن بُعد");
    }
    if (context) {
      if (listing.ownerId && context.following.has(listing.ownerId)) {
        score += 15;
        reasons.push("تتابع صاحب المساهمة");
      }
      if (context.engagedListings.has(listing.id)) {
        score += 10;
        reasons.push("سبق أن شاهدت أو تفاعلت مع هذه المساهمة");
      }
      weight += 25;
      if (context.behaviorTopicWeights.size) {
        const affinity = topicAffinity(listing, context);
        score += affinity * 10;
        weight += 10;
        if (affinity >= 0.2) reasons.push("يتوافق مع ما تشاهده وتتفاعل معه");
      }
    }
    return { listing, score: weight ? Math.round(score / weight * 100) : 0, reasons };
  }).filter(match => match.score >= 20).sort((a,b) => b.score - a.score).slice(0,6);
}
