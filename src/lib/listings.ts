import type { KernelRecord } from "@/lib/sanad-kernel-client";
import type { Listing, ListingKind } from "@/lib/matching";
import { kernelCreate, kernelCurrentUser, kernelDelete, kernelList, kernelRead, kernelUpdate } from "@/lib/sanad-kernel-client";


type ListingRow = KernelRecord & {
  $id: string;
  $createdAt?: string;
  ownerId: string;
  ownerName?: string;
  kind: ListingKind;
  postType?: "request" | "offer" | "question";
  title: string;
  description: string;
  category: string;
  skills: string[];
  city: string;
  remote: boolean;
  availability: string;
  terms: string;
  createdAt: string;
  status?: "open" | "completed";
};

function toListing(row: ListingRow): Listing {
  return {
    id: row.$id,
    ownerId: row.ownerId,
    ownerName: row.ownerName || "عضو سند",
    kind: row.kind,
    postType: row.postType || row.kind,
    title: row.title,
    description: row.description,
    category: row.category,
    skills: Array.isArray(row.skills) ? row.skills : [],
    city: row.city,
    remote: row.remote,
    availability: row.availability,
    terms: row.terms,
    createdAt: row.createdAt || row.$createdAt || new Date(0).toISOString(),
    status: row.status === "completed" ? "completed" : "open",
  };
}

export async function listListings(): Promise<Listing[]> {
  const rows=await kernelList<ListingRow>("listings");
  rows.sort((a,b)=>Date.parse(b.createdAt||"")-Date.parse(a.createdAt||""));
  let blockedIds:string[]=[];
  try{
    const user=await kernelCurrentUser();
    const edges=await kernelList<{ $id:string; blockerId:string; blockedId:string }>("blocks");
    blockedIds=edges.flatMap(edge=>Number(edge.blockerId)===Number(user.$id)?[edge.blockedId]:Number(edge.blockedId)===Number(user.$id)?[edge.blockerId]:[]);
  }catch{/* public visitors or accounts without blocks */}
  return rows.filter(row=>!blockedIds.includes(row.ownerId)).map(toListing);
}

export async function createListing(input: Omit<Listing,"id"|"createdAt">): Promise<Listing> {
  const user=await kernelCurrentUser();
  const data={
    ownerId:user.$id,ownerName:user.name||"عضو سند",kind:input.kind,
    postType:input.postType||input.kind,title:input.title.trim(),
    description:input.description.trim(),category:input.category,skills:input.skills,
    city:input.city,remote:input.remote,availability:input.availability,
    terms:input.terms,createdAt:new Date().toISOString(),status:"open",
  };
  const id=await kernelCreate("listings",data);
  return toListing(await kernelRead<ListingRow>("listings",id));
}

export async function updateListingStatus(listingId:string,status:"open"|"completed"):Promise<Listing>{
 const user=await kernelCurrentUser();
 const existing=await kernelRead<ListingRow>("listings",listingId);
 if(existing.ownerId!==user.$id)throw new Error("لا يمكنك تغيير حالة مساهمة لا تملكها.");
 const { $id: _listingId, ...data } = existing;
 await kernelUpdate("listings",listingId,{...data,status});
 return toListing(await kernelRead<ListingRow>("listings",listingId));
}

export async function deleteListing(listingId:string):Promise<void>{
 const user=await kernelCurrentUser();
 const existing=await kernelRead<ListingRow>("listings",listingId);
 if(existing.ownerId!==user.$id)throw new Error("لا يمكنك حذف مساهمة لا تملكها.");
 await kernelDelete("listings",listingId);
}
