export type ListingKind = "request" | "offer";
export type PostType = "request" | "offer" | "question";
export type Listing = { id:string; ownerId?:string; ownerName?:string; kind:ListingKind; postType?:PostType; title:string; description:string; category:string; skills:string[]; city:string; remote:boolean; availability:string; terms:string; createdAt:string; status?:"open"|"completed" };
export type Match = { listing:Listing; score:number; reasons:string[] };
const norm=(s:string)=>s.trim().toLocaleLowerCase("ar");
const overlap=(a:string[],b:string[])=>{const aa=a.map(norm).filter(Boolean),bb=b.map(norm).filter(Boolean);if(!aa.length||!bb.length)return null;return aa.filter(x=>bb.some(y=>x===y||x.includes(y)||y.includes(x))).length/Math.max(aa.length,bb.length)};
export function rankMatches(source:Listing,candidates:Listing[]):Match[]{return candidates.filter(x=>(x.postType??x.kind)!=="question"&&x.kind!==source.kind&&x.id!==source.id).map(listing=>{let score=0,weight=0;const reasons:string[]=[];const skills=overlap(source.skills,listing.skills);if(skills!==null){score+=skills*35;weight+=35;if(skills>0)reasons.push("توافق المهارات")}const category=norm(source.category)===norm(listing.category);if(source.category&&listing.category){score+=(category?1:0)*25;weight+=25;if(category)reasons.push("نفس المجال")}if(source.city&&listing.city){const local=norm(source.city)===norm(listing.city),fit=local||source.remote||listing.remote;score+=(fit?1:0)*15;weight+=15;if(local)reasons.push("نفس المنطقة");else if(fit)reasons.push("إمكانية العمل عن بُعد")}else if(source.remote||listing.remote){score+=15;weight+=15;reasons.push("مرونة الموقع")}if(source.availability&&listing.availability){const fit=norm(source.availability)===norm(listing.availability)||norm(source.availability)==="مرن"||norm(listing.availability)==="مرن";score+=(fit?1:0)*15;weight+=15;if(fit)reasons.push("توافق التوفر")}if(source.terms&&listing.terms){const fit=norm(source.terms)===norm(listing.terms)||norm(source.terms)==="قابل للنقاش"||norm(listing.terms)==="قابل للنقاش";score+=(fit?1:0)*10;weight+=10;if(fit)reasons.push("شروط تعاون مناسبة")}return{listing,score:weight?Math.round(score/weight*100):0,reasons}}).filter(x=>x.score>=20).sort((a,b)=>b.score-a.score)}

export type MemberMatchProfile={city?:string;interests?:string};
export function rankProfileMatches(profile:MemberMatchProfile,candidates:Listing[]):Match[]{
 const interests=(profile.interests||"").split(/[،,;|]/).map(norm).filter(Boolean);
 return candidates.map(listing=>{
  let score=0,weight=0;const reasons:string[]=[];
  if(interests.length&&listing.skills.length){const matched=listing.skills.filter(skill=>interests.some(term=>term===norm(skill)||term.includes(norm(skill))||norm(skill).includes(term))).length;const fit=matched/Math.max(interests.length,listing.skills.length);score+=fit*55;weight+=55;if(matched)reasons.push("مهارات واهتمامات مشتركة");}
  if(profile.city&&listing.city){const local=norm(profile.city)===norm(listing.city);score+=(local?1:0)*30;weight+=30;if(local)reasons.push("قريب من منطقتك");else if(listing.remote)reasons.push("متاح عن بُعد");}
  if(listing.remote){score+=15;weight+=15;}
  return {listing,score:weight?Math.round(score/weight*100):0,reasons};
 }).filter(match=>match.score>=20).sort((a,b)=>b.score-a.score).slice(0,6);
}
