/**
 * Pure helpers behind the Gallery tab: which catalog entries count as photos/videos and how they
 * are grouped into day sections (newest first). Kept free of React and Telegram so it is cheap to
 * test and to reuse.
 */
import type { TeleFile } from "../types";
import { getFileExtension } from "./fileUtils";
import { isFolderEntry } from "./folderOperations";

export type GalleryFilter = "all" | "photos" | "videos";
export type GalleryMediaKind = "photo" | "video";

export interface GalleryGroup {
  /** Local calendar day, `YYYY-MM-DD`. */
  key: string;
  /** Human label in the UI language ("Today", "Yesterday", "Mon, Dec 15", …). */
  label: string;
  items: TeleFile[];
}

/** Image extensions that are not photos (icons, design sources, exotic bitmaps). */
const NON_PHOTO_IMAGE_EXTS = new Set(["svg", "ico", "psd", "ai", "xbm", "ppm", "pgm", "pbm", "tga"]);

/** Photo extensions recognised when the stored MIME type is missing or generic. */
const PHOTO_EXTS = new Set([
  "jpg", "jpeg", "png", "gif", "bmp", "webp", "tiff", "tif", "heic", "heif", "avif", "jxl",
  "raw", "cr2", "nef", "orf", "arw", "dng",
]);

const VIDEO_EXTS = new Set([
  "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v", "3gp", "mpeg", "mpg", "ogv", "mts", "m2ts",
]);

/**
 * `.ts` is both MPEG transport stream and TypeScript, and some systems label TypeScript sources
 * `video/mp2t`. Real transport streams are far larger than any source file.
 */
const TS_MIN_VIDEO_BYTES = 1024 * 1024;

const DAY_MS = 86_400_000;

/** Whether the entry is a photo or a video (and which), or null for everything else. */
export function galleryMediaKind(
  file: Pick<TeleFile, "name" | "mime" | "size">
): GalleryMediaKind | null {
  const ext = getFileExtension(file.name);
  const mime = (file.mime || "").toLowerCase();

  if (ext === "ts") {
    return mime.startsWith("video/") && file.size >= TS_MIN_VIDEO_BYTES ? "video" : null;
  }
  if (mime.startsWith("video/") || VIDEO_EXTS.has(ext)) return "video";

  if (mime.startsWith("image/")) {
    return NON_PHOTO_IMAGE_EXTS.has(ext) || mime === "image/svg+xml" ? null : "photo";
  }
  return PHOTO_EXTS.has(ext) ? "photo" : null;
}

/** True when the entry belongs in the Gallery (uploaded, not trashed/archived, a photo or video). */
export function isGalleryItem(file: TeleFile): boolean {
  if (!file || file.trashed || file.archived) return false;
  if (isFolderEntry(file)) return false;
  if (!(file.messageId > 0)) return false;
  return galleryMediaKind(file) !== null;
}

function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function capitalize(text: string, locale: string): string {
  if (!text) return text;
  try {
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  } catch {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
}

/** "Today" / "Yesterday" for the last two days, otherwise a short localized date. */
export function formatGalleryDayLabel(date: Date, now: Date, locale: string): string {
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);

  if (diffDays === 0 || diffDays === 1) {
    try {
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
      return capitalize(rtf.format(diffDays === 0 ? 0 : -1, "day"), locale);
    } catch {
      /* unsupported locale: fall through to the plain date */
    }
  }

  const sameYear = date.getFullYear() === now.getFullYear();
  const options: Intl.DateTimeFormatOptions = sameYear
    ? { weekday: "short", day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" };
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat("en", options).format(date);
  }
}

/** Filters the catalog to Gallery items, newest first, grouped by local calendar day. */
export function buildGalleryGroups(
  files: readonly TeleFile[],
  options: { filter?: GalleryFilter; locale?: string; now?: number } = {}
): GalleryGroup[] {
  const filter = options.filter ?? "all";
  const locale = options.locale || "en";
  const now = new Date(options.now ?? Date.now());

  const items: Array<{ file: TeleFile; at: number }> = [];
  for (const file of files) {
    if (!isGalleryItem(file)) continue;
    if (filter !== "all") {
      const kind = galleryMediaKind(file);
      if ((filter === "photos") !== (kind === "photo")) continue;
    }
    const at = Number.isFinite(file.uploadedAt) ? file.uploadedAt : 0;
    items.push({ file, at });
  }

  items.sort((a, b) => b.at - a.at || b.file.messageId - a.file.messageId);

  const groups: GalleryGroup[] = [];
  let current: GalleryGroup | null = null;
  for (const { file, at } of items) {
    const date = new Date(at);
    const key = dayKey(date);
    if (!current || current.key !== key) {
      current = { key, label: formatGalleryDayLabel(date, now, locale), items: [] };
      groups.push(current);
    }
    current.items.push(file);
  }
  return groups;
}

/** The first `limit` items across all groups (for progressive rendering); empty groups dropped. */
export function takeGalleryItems(groups: readonly GalleryGroup[], limit: number): GalleryGroup[] {
  const out: GalleryGroup[] = [];
  let left = Math.max(0, Math.floor(limit));
  for (const group of groups) {
    if (left <= 0) break;
    const items = group.items.length <= left ? group.items : group.items.slice(0, left);
    out.push(items === group.items ? group : { ...group, items });
    left -= items.length;
  }
  return out;
}

export function countGalleryItems(groups: readonly GalleryGroup[]): number {
  let total = 0;
  for (const group of groups) total += group.items.length;
  return total;
}
