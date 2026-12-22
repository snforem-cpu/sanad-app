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
import { filterBlockedContent } from "@/lib/social-interaction-rules";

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
    createdAt: row.createdAt || row.$createdAt,
    status: row.status === "completed" ? "completed" : "open",
  };
}

export async function listListings(): Promise<Listing[]> {
  const rows: ListingRow[] = [];
  let offset = 0;
  const pageSize = 100;
  while (true) {
    const page = await tablesDB.listRows<ListingRow>({
      databaseId: DATABASE_ID,
      tableId: TABLE_ID,
      queries: [Query.orderDesc("$createdAt"), Query.limit(pageSize), Query.offset(offset)],
    });
    rows.push(...page.rows);
    if (page.rows.length < pageSize) break;
    offset += page.rows.length;
  }
  let blockedIds:string[]=[];
  try{
    const user=await appwriteAccount.get();
    const [outgoing,incoming]=await Promise.all([
      tablesDB.listRows<Models.Row & {blockedId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[user.$id]),Query.limit(500)]}),
      tablesDB.listRows<Models.Row & {blockerId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockedId",[user.$id]),Query.limit(500)]}),
    ]);
    blockedIds=[...outgoing.rows.map(x=>x.blockedId),...incoming.rows.map(x=>x.blockerId)];
  }catch{/* public visitors or accounts without blocks */}
  return filterBlockedContent(rows,blockedIds).map(toListing);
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
      status: "open",
    },
    permissions: [
      Permission.read(Role.any()),
      Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });

  return toListing(row);
}


export async function updateListingStatus(listingId: string, status: "open" | "completed"): Promise<Listing> {
  const user = await appwriteAccount.get();
  const existing = await tablesDB.getRow<ListingRow>({ databaseId: DATABASE_ID, tableId: TABLE_ID, rowId: listingId });
  if (existing.ownerId !== user.$id) throw new Error("لا يمكنك تغيير حالة مساهمة لا تملكها.");
  const row = await tablesDB.updateRow<ListingRow>({
    databaseId: DATABASE_ID, tableId: TABLE_ID, rowId: listingId, data: { status },
  });
  return toListing(row);
}

export async function deleteListing(listingId: string): Promise<void> {
  const user = await appwriteAccount.get();
  const existing = await tablesDB.getRow<ListingRow>({ databaseId: DATABASE_ID, tableId: TABLE_ID, rowId: listingId });
  if (existing.ownerId !== user.$id) throw new Error("لا يمكنك حذف مساهمة لا تملكها.");
  await tablesDB.deleteRow({ databaseId: DATABASE_ID, tableId: TABLE_ID, rowId: listingId });
}
