export const MAX_POST_IMAGE_COUNT = 5;
export const MAX_COMPOSER_IMAGE_SIZE = 15 * 1024 * 1024;
export const MAX_COMPOSER_TOTAL_SIZE = 35 * 1024 * 1024;

export type ComposerImage = { type: string; size: number };

export function validateSocialPostFiles(files: ComposerImage[]): void {
  if (files.length > MAX_POST_IMAGE_COUNT) {
    throw new Error("يمكنك إضافة 5 صور كحد أقصى في المنشور الواحد.");
  }
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  if (totalSize > MAX_COMPOSER_TOTAL_SIZE) {
    throw new Error("إجمالي حجم الصور في المنشور يجب ألا يتجاوز 35 ميغابايت.");
  }
  for (const file of files) {
    if (!file.type.startsWith("image/")) {
      throw new Error("يمكن رفع الصور فقط دون مقاطع فيديو.");
    }
    if (file.size > MAX_COMPOSER_IMAGE_SIZE) {
      throw new Error("يجب ألا يتجاوز حجم الصورة الواحدة 15 ميغابايت.");
    }
  }
}
