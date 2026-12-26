import type { Models } from "appwrite";
import { kernelCurrentUser } from "@/lib/sanad-kernel-client";
import { createMemberNotification } from "@/lib/community";
import { kernelCreate, kernelCurrentUser, kernelList, kernelRead } from "@/lib/sanad-kernel-client";


export type Reply = {
  id: string;
  listingId: string;
  body: string;
  createdAt: string;
  ownerId?: string;
  ownerName?: string;
};

type ReplyRow = Models.Row & {
  $id: string;
  listingId: string;
  ownerId: string;
  ownerName?: string;
  body: string;
  createdAt: string;
};

function toReply(row: ReplyRow): Reply {
  return {
    id: row.$id,
    ownerId: row.ownerId,
    ownerName: row.ownerName || "عضو سند",
    listingId: row.listingId,
    body: row.body,
    createdAt: new Date(row.createdAt).toLocaleString("ar"),
  };
}

export async function listReplies(listingId: string): Promise<Reply[]> {
  const rows=await kernelList<ReplyRow>("answers");
  return rows.filter(row=>row.listingId===listingId)
    .sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)).map(toReply);
}

export async function listRepliesForListings(listingIds: string[]): Promise<Record<string, Reply[]>> {
  const grouped: Record<string, Reply[]> = {};
  for (const id of listingIds) grouped[id] = [];
  if (!listingIds.length) return grouped;
  const rows=await kernelList<ReplyRow>("answers");
  for (const row of rows) if(grouped[row.listingId]) grouped[row.listingId].push(toReply(row));
  return grouped;
}

export async function createReply(listingId: string, body: string): Promise<Reply> {
  const cleanBody = body.trim();
  if (cleanBody.length < 2 || cleanBody.length > 2000) {
    throw new Error("Reply must be between 2 and 2000 characters.");
  }
  const parent = await kernelRead<Models.Row & {postType:string;ownerId:string}>("listings",listingId);
  if (parent.postType !== "question") {
    throw new Error("Replies can only be added to community questions.");
  }
  const user = await kernelCurrentUser();
  if(parent.ownerId&&parent.ownerId!==user.$id){
    const edges=await kernelList<{blockerId:string;blockedId:string}>("blocks");
    if(edges.some(edge=>(edge.blockerId===user.$id&&edge.blockedId===parent.ownerId)||(edge.blockerId===parent.ownerId&&edge.blockedId===user.$id)))throw new Error("لا يمكنك الإجابة بسبب الحظر بين الحسابين.");
  }
  const id=await kernelCreate("answers",{
    listingId,ownerId:user.$id,ownerName:user.name||"عضو سند",
    body:cleanBody,createdAt:new Date().toISOString(),
  });
  const row=await kernelRead<ReplyRow>("answers",id);
  if(parent.ownerId)await createMemberNotification({recipientId:String(parent.ownerId),type:"question_answer",title:"إجابة جديدة على سؤالك",body:(user.name||"أحد أعضاء سند")+" أضاف إجابة: "+cleanBody.slice(0,100),targetType:"listing",targetId:listingId});
  return toReply(row);
}
