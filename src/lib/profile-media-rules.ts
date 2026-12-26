export const MAX_PROFILE_IMAGE_SIZE = 8 * 1024 * 1024;

export type ProfileImageFile = { type: string; size: number };

export function validateProfileImage(file: ProfileImageFile): void {
  if (!file.type.startsWith("image/")) {
    throw new Error("يرجى اختيار صورة صالحة.");
  }
  if (file.size > MAX_PROFILE_IMAGE_SIZE) {
    throw new Error("حجم الصورة يجب ألا يتجاوز 8 ميغابايت.");
  }
}
