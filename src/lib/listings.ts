import { sanadApi } from "@/lib/sanad-runtime";
import type { Listing, ListingKind } from "@/lib/matching";

type ApiListing = {
  $id: string; ownerId: string; ownerName?: string; kind: ListingKind;
  postType?: "request" | "offer" | "question"; title: string; description: string;
  category: string; skills?: string[]; city: string; remote: boolean;
  availability: string; terms: string; createdAt?: string; $createdAt?: string;
  status?: "open" | "completed";
};

function toListing(row: ApiListing): Listing {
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
    remote: Boolean(row.remote),
    availability: row.availability,
    terms: row.terms,
    createdAt: row.createdAt || row.$createdAt || "",
    status: row.status === "completed" ? "completed" : "open",
  };
}

export async function listListings(): Promise<Listing[]> {
  const rows: ApiListing[] = [];
  let offset = 0;
  const pageSize = 50;
  while (true) {
    const page = await sanadApi.listListings({ limit: pageSize, offset }) as { listings?: ApiListing[] };
    const items = page.listings || [];
    rows.push(...items);
    if (items.length < pageSize || offset >= 5000) break;
    offset += items.length;
  }
  return rows.map(toListing);
}

export async function createListing(input: Omit<Listing, "id" | "createdAt">): Promise<Listing> {
  const result = await sanadApi.createListing({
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
  }) as { listing?: ApiListing };
  if (!result.listing) throw new Error("لم تصل استجابة صحيحة من خدمة المساهمات.");
  return toListing(result.listing);
}

export async function updateListingStatus(listingId: string, status: "open" | "completed"): Promise<Listing> {
  const result = await sanadApi.updateListingStatus(listingId, status) as { listing?: ApiListing };
  if (!result.listing) throw new Error("لم تصل استجابة صحيحة من خدمة المساهمات.");
  return toListing(result.listing);
}

export async function deleteListing(listingId: string): Promise<void> {
  await sanadApi.deleteListing(listingId);
}
