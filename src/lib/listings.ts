import type { Models } from "appwrite";
import {
  ID,
  Permission,
  Query,
  Role,
  TablesDB,
} from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import type { Listing, ListingKind } from "@/lib/matching";

const tablesDB = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const TABLE_ID = "listings";

type ListingRow = Models.Row & {
  $id: string;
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
    createdAt: new Date(row.createdAt).toLocaleDateString("ar"),
  };
}

export async function listListings(): Promise<Listing[]> {
  const result = await tablesDB.listRows<ListingRow>({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    queries: [Query.orderDesc("$createdAt"), Query.limit(100)],
  });
  let blockedIds:string[]=[];
  try{
    const user=await appwriteAccount.get();
    const [outgoing,incoming]=await Promise.all([
      tablesDB.listRows<Models.Row & {blockedId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[user.$id]),Query.limit(500)]}),
      tablesDB.listRows<Models.Row & {blockerId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockedId",[user.$id]),Query.limit(500)]}),
    ]);
    blockedIds=[...outgoing.rows.map(x=>x.blockedId),...incoming.rows.map(x=>x.blockerId)];
  }catch{/* public visitors or accounts without blocks */}
  return result.rows.filter(row=>!blockedIds.includes(row.ownerId)).map(toListing);
}

export async function createListing(
  input: Omit<Listing, "id" | "createdAt">,
): Promise<Listing> {
  const user = await appwriteAccount.get();
  const rowId = ID.unique();
  const createdAt = new Date().toISOString();

  const row = await tablesDB.createRow<ListingRow>({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    rowId,
    data: {
      ownerId: user.$id,
      ownerName: user.name || "عضو سند",
      kind: input.kind,
      postType: input.postType || input.kind,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      skills: input.skills,
      city: input.city,
      remote: input.remote,
      availability: input.availability,
      terms: input.terms,
      createdAt,
    },
    permissions: [
      Permission.read(Role.any()),
      Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });

  return toListing(row);
}
