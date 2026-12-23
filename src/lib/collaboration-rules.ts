export type CollaborationStatus = "proposed" | "in_progress" | "completed" | "cancelled";

export type CollaborationState = {
  requesterId: string;
  ownerId: string;
  status: CollaborationStatus | string;
  requesterCompleted?: boolean | null;
  ownerCompleted?: boolean | null;
};

export type CollaborationStatusPatch = {
  status: CollaborationStatus;
  updatedAt: string;
  updatedBy: string;
  requesterCompleted?: boolean;
  ownerCompleted?: boolean;
  completedAt?: string;
};

export function buildCollaborationStatusPatch(
  row: CollaborationState,
  userId: string,
  status: CollaborationStatus,
  now: string,
): CollaborationStatusPatch {
  if (row.requesterId !== userId && row.ownerId !== userId) {
    throw new Error("هذه الخطوة متاحة لطرفي التعاون فقط.");
  }
  if (row.status === "completed" || row.status === "cancelled") {
    throw new Error("تم إغلاق هذا التعاون ولا يمكن تغيير حالته.");
  }
  if (status === "in_progress" && row.status === "proposed" && userId !== row.ownerId) {
    throw new Error("قبول بدء التعاون متاح لصاحب العرض أو الطلب فقط.");
  }
  if (status === "completed") {
    if (row.status !== "in_progress") {
      throw new Error("ابدأ التعاون أولاً قبل تأكيد إكماله.");
    }
    const requesterCompleted = Boolean(row.requesterCompleted) || userId === row.requesterId;
    const ownerCompleted = Boolean(row.ownerCompleted) || userId === row.ownerId;
    const bothConfirmed = requesterCompleted && ownerCompleted;
    return {
      requesterCompleted,
      ownerCompleted,
      status: bothConfirmed ? "completed" : "in_progress",
      updatedAt: now,
      updatedBy: userId,
      ...(bothConfirmed ? { completedAt: now } : {}),
    };
  }
  return { status, updatedAt: now, updatedBy: userId };
}

export function assertReviewRating(rating: number): void {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("التقييم يجب أن يكون من نجمة إلى خمس نجوم.");
  }
}

export function assertReviewEligibility(
  collaboration: { status: string; requesterId: string; ownerId: string },
  listing: { postType?: string; kind?: string },
  userId: string,
  reviewedUserId: string,
): void {
  if (collaboration.status !== "completed") {
    throw new Error("يمكن تقييم التعاون بعد إكماله فقط.");
  }
  if ((listing.postType || listing.kind) !== "offer") {
    throw new Error("التقييم متاح للخدمات والمهارات المعروضة فقط.");
  }
  if (userId !== collaboration.requesterId || reviewedUserId !== collaboration.ownerId) {
    throw new Error("التقييم مخصص لصاحب الخدمة من الشخص الذي استفاد منها.");
  }
}

export function normalizeReviewComment(comment: string): string {
  return comment.trim().slice(0, 1000);
}
