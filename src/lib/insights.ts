"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { kernelCurrentUser, kernelList } from "@/lib/sanad-kernel-client";
import { listOwnedContentViews } from "@/lib/content-views";

type Row = { $id:string; [key:string]:any };
type EventItem = { at:string;kind:"content"|"engagement"|"views";label:string };
export type ViewSourceInsight={source:string;label:string;views:number;reach:number};
export type InsightContent={id:string;title:string;type:"منشور"|"سؤال"|"طلب"|"عرض";createdAt:string;likes:number;comments:number;shares:number;replies:number;views:number;reach:number;engagement:number};
export type MemberInsights={
 followers:number;following:number;posts:number;questions:number;listings:number;repliesWritten:number;
 likesReceived:number;commentsReceived:number;sharesReceived:number;listingLikes:number;answersReceived:number;
 questionFollowers:number;replyLikes:number;replyEndorsements:number;engagementTotal:number;viewsTotal:number;
 reachTotal:number;postViews:number;listingViews:number;events:EventItem[];topContent:InsightContent[];
 sourceBreakdown:ViewSourceInsight[];generatedAt:string;
};
function eventDate(row:Row){return String(row.createdAt||"");}
function addEvents(events:EventItem[],rows:Row[],label:string,kind:EventItem["kind"]){
 for(const row of rows){const at=eventDate(row);if(at&&Number.isFinite(Date.parse(at)))events.push({at,kind,label});}
}
export async function getMemberInsights():Promise<MemberInsights>{
 const user=await kernelCurrentUser(),uid=user.$id;
 const [allPosts,allListings,allAnswers,reactions,comments,views]=await Promise.all([
  kernelList<Row>("posts"),kernelList<Row>("listings"),kernelList<Row>("answers"),
  kernelList<Row>("reactions"),kernelList<Row>("comments"),listOwnedContentViews(uid),
 ]);
 const posts=allPosts.filter(row=>row.ownerId===uid).sort((a,b)=>Date.parse(b.createdAt||"")-Date.parse(a.createdAt||""));
 const listings=allListings.filter(row=>row.ownerId===uid).sort((a,b)=>Date.parse(b.createdAt||"")-Date.parse(a.createdAt||""));
 const writtenReplies=allAnswers.filter(row=>row.ownerId===uid);
 const follows=reactions.filter(row=>row.reactionType==="social_follow");
 const followers=follows.filter(row=>row.ownerId===uid).length,following=follows.filter(row=>row.userId===uid).length;
 const questions=listings.filter(row=>(row.postType||row.kind)==="question");
 const requestOffers=listings.filter(row=>(row.postType||row.kind)!=="question");
 const postIds=new Set(posts.map(row=>row.$id)),questionIds=new Set(questions.map(row=>row.$id)),replyIds=new Set(writtenReplies.map(row=>row.$id));
 const postReactions=reactions.filter(row=>postIds.has(String(row.targetId||row.postId||""))&&(row.reactionType||"like")==="like");
 const postComments=comments.filter(row=>postIds.has(String(row.postId)));
 const shares=allPosts.filter(row=>postIds.has(String(row.sharedPostId||"")));
 const listingInteractions=reactions.filter(row=>questionIds.has(String(row.targetId))&&row.targetType==="listing");
 const questionAnswers=allAnswers.filter(row=>questionIds.has(String(row.listingId)));
 const questionFollows=reactions.filter(row=>questionIds.has(String(row.targetId))&&row.reactionType==="question_follow");
 const replyInteractions=reactions.filter(row=>replyIds.has(String(row.targetId))&&row.targetType==="reply");
 const viewCounts=new Map<string,number>(),reachMembers=new Map<string,Set<string>>();
 for(const row of views){const key=String(row.targetType)+":"+String(row.targetId);viewCounts.set(key,(viewCounts.get(key)||0)+1);if(!reachMembers.has(key))reachMembers.set(key,new Set());reachMembers.get(key)!.add(String(row.userId));}
 const contentViews=(type:string,id:string)=>viewCounts.get(type+":"+id)||0;
 const contentReach=(type:string,id:string)=>reachMembers.get(type+":"+id)?.size||0;
 const postViews=views.filter(row=>row.targetType==="social_post").length;
 const listingViews=views.filter(row=>row.targetType==="listing").length;
 const viewsTotal=postViews+listingViews,reachTotal=[...reachMembers.values()].reduce((sum,set)=>sum+set.size,0);
 const sourceLabels:Record<string,string>={home_feed:"الخلاصة الرئيسية",community_feed:"مجتمع سند",profile:"الملف الشخصي",listing_detail:"تفاصيل الطلب أو العرض",search:"البحث",other:"مصادر أخرى"};
 const sourceMap=new Map<string,{views:number;members:Set<string>}>();
 for(const row of views){const raw=String(row.city||"source:other");const sourcePart=raw.split(";").find(part=>part.startsWith("source:"))||"source:other";const source=sourcePart.slice(7);if(!sourceMap.has(source))sourceMap.set(source,{views:0,members:new Set()});const item=sourceMap.get(source)!;item.views++;item.members.add(String(row.userId));}
 const sourceBreakdown=[...sourceMap.entries()].map(([source,value])=>({source,label:sourceLabels[source]||sourceLabels.other,views:value.views,reach:value.members.size})).sort((a,b)=>b.views-a.views);
 const postReactionCounts=new Map<string,number>(),postCommentCounts=new Map<string,number>(),postShareCounts=new Map<string,number>(),answerCounts=new Map<string,number>(),listingLikeCounts=new Map<string,number>();
 for(const row of postReactions){const id=String(row.targetId||row.postId);postReactionCounts.set(id,(postReactionCounts.get(id)||0)+1);}
 for(const row of postComments){const id=String(row.postId);postCommentCounts.set(id,(postCommentCounts.get(id)||0)+1);}
 for(const row of shares){const id=String(row.sharedPostId);postShareCounts.set(id,(postShareCounts.get(id)||0)+1);}
 for(const row of questionAnswers){const id=String(row.listingId);answerCounts.set(id,(answerCounts.get(id)||0)+1);}
 for(const row of listingInteractions)if(row.reactionType==="like"){const id=String(row.targetId);listingLikeCounts.set(id,(listingLikeCounts.get(id)||0)+1);}
 const likesReceived=postReactions.length,commentsReceived=postComments.length,sharesReceived=shares.length;
 const listingLikes=listingInteractions.filter(row=>row.reactionType==="like").length;
 const replyLikes=replyInteractions.filter(row=>row.reactionType==="like").length,replyEndorsements=replyInteractions.filter(row=>row.reactionType==="endorse").length;
 const answersReceived=questionAnswers.length,questionFollowersTotal=questionFollows.length;
 const engagementTotal=likesReceived+commentsReceived+sharesReceived+listingLikes+replyLikes+replyEndorsements+questionFollowersTotal;
 const events:EventItem[]=[];
 addEvents(events,posts,"منشور جديد","content");addEvents(events,listings,"مساهمة جديدة","content");addEvents(events,writtenReplies,"إجابة كتبتها","content");
 addEvents(events,postReactions,"إعجاب بمنشور","engagement");addEvents(events,postComments,"تعليق على منشور","engagement");addEvents(events,shares,"مشاركة منشور","engagement");
 addEvents(events,listingInteractions,"تفاعل مع سؤال أو مساهمة","engagement");addEvents(events,questionAnswers,"إجابة على سؤالك","engagement");addEvents(events,questionFollows,"متابعة سؤالك","engagement");
 addEvents(events,replyInteractions,"تفاعل مع إجابتك","engagement");addEvents(events,views,"مشاهدة محتوى","views");
 const topContent:InsightContent[]=[
  ...posts.map(post=>{const likes=postReactionCounts.get(post.$id)||0,commentsCount=postCommentCounts.get(post.$id)||0,sharesCount=postShareCounts.get(post.$id)||0,viewsCount=contentViews("social_post",post.$id),reach=contentReach("social_post",post.$id);return {id:post.$id,title:String(post.body||(post.mediaId?"منشور بصورة أو فيديو":"منشور")),type:"منشور" as const,createdAt:String(post.createdAt||""),likes,comments:commentsCount,shares:sharesCount,replies:0,views:viewsCount,reach,engagement:likes+commentsCount+sharesCount};}),
  ...listings.map(item=>{const question=(item.postType||item.kind)==="question",likes=listingLikeCounts.get(item.$id)||0,answers=answerCounts.get(item.$id)||0,viewsCount=contentViews("listing",item.$id),reach=contentReach("listing",item.$id);return {id:item.$id,title:String(item.title||"مساهمة"),type:(question?"سؤال":item.postType==="offer"||item.kind==="offer"?"عرض":"طلب") as InsightContent["type"],createdAt:String(item.createdAt||""),likes,comments:0,shares:0,replies:answers,views:viewsCount,reach,engagement:likes+answers};}),
 ].sort((a,b)=>b.engagement-a.engagement||Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,5);
 return {followers,following,posts:posts.length,questions:questions.length,listings:requestOffers.length,repliesWritten:writtenReplies.length,likesReceived,commentsReceived,sharesReceived,listingLikes,answersReceived,questionFollowers:questionFollowersTotal,replyLikes,replyEndorsements,engagementTotal,viewsTotal,reachTotal,postViews,listingViews,events:events.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)),topContent,sourceBreakdown,generatedAt:new Date().toISOString()};
}
