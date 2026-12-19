import { describe, expect, it } from "vitest";
import type { TeleFile } from "../../types";
import {
  buildGalleryGroups,
  countGalleryItems,
  formatGalleryDayLabel,
  galleryMediaKind,
  isGalleryItem,
  takeGalleryItems,
} from "../galleryGroups";

let counter = 0;
function file(overrides: Partial<TeleFile> = {}): TeleFile {
  counter += 1;
  return {
    id: `f${counter}`,
    name: `IMG_${counter}.jpg`,
    size: 2_000_000,
    mime: "image/jpeg",
    folderPath: "/",
    messageId: 1000 + counter,
    channelId: "c1",
    uploadedAt: 0,
    ...overrides,
  };
}

/** Local noon of the given calendar day, so day boundaries never depend on the test timezone. */
function noon(y: number, m: number, d: number): number {
  return new Date(y, m - 1, d, 12, 0, 0).getTime();
}

describe("galleryMediaKind", () => {
  it("classifies photos and videos by MIME type or extension", () => {
    expect(galleryMediaKind({ name: "a.jpg", mime: "image/jpeg", size: 1 })).toBe("photo");
    expect(galleryMediaKind({ name: "a.HEIC", mime: "", size: 1 })).toBe("photo");
    expect(galleryMediaKind({ name: "a.dng", mime: "application/octet-stream", size: 1 })).toBe("photo");
    expect(galleryMediaKind({ name: "a.mp4", mime: "video/mp4", size: 1 })).toBe("video");
    expect(galleryMediaKind({ name: "a.mkv", mime: "", size: 1 })).toBe("video");
  });

  it("ignores things that are not photos or videos", () => {
    expect(galleryMediaKind({ name: "logo.svg", mime: "image/svg+xml", size: 1 })).toBeNull();
    expect(galleryMediaKind({ name: "icon.ico", mime: "image/x-icon", size: 1 })).toBeNull();
    expect(galleryMediaKind({ name: "design.psd", mime: "image/vnd.adobe.photoshop", size: 1 })).toBeNull();
    expect(galleryMediaKind({ name: "song.mp3", mime: "audio/mpeg", size: 1 })).toBeNull();
    expect(galleryMediaKind({ name: "notes.pdf", mime: "application/pdf", size: 1 })).toBeNull();
  });

  it("does not mistake TypeScript sources for MPEG transport streams", () => {
    expect(galleryMediaKind({ name: "index.ts", mime: "video/mp2t", size: 4_000 })).toBeNull();
    expect(galleryMediaKind({ name: "index.ts", mime: "", size: 4_000 })).toBeNull();
    expect(galleryMediaKind({ name: "clip.ts", mime: "video/mp2t", size: 50_000_000 })).toBe("video");
  });
});

describe("isGalleryItem", () => {
  it("accepts uploaded photos and videos only", () => {
    expect(isGalleryItem(file())).toBe(true);
    expect(isGalleryItem(file({ name: "v.mp4", mime: "video/mp4" }))).toBe(true);
    expect(isGalleryItem(file({ trashed: true }))).toBe(false);
    expect(isGalleryItem(file({ archived: true }))).toBe(false);
    expect(isGalleryItem(file({ messageId: 0 }))).toBe(false);
    expect(isGalleryItem(file({ mime: "inode/directory", name: "Trips" }))).toBe(false);
    expect(isGalleryItem(file({ name: "doc.pdf", mime: "application/pdf" }))).toBe(false);
  });
});

describe("buildGalleryGroups", () => {
  const now = noon(2026, 12, 19);

  it("groups by local day, newest first, and keeps same-day items together", () => {
    const a = file({ uploadedAt: noon(2026, 12, 19) });
    const b = file({ uploadedAt: noon(2026, 12, 19) + 60_000 });
    const c = file({ uploadedAt: noon(2026, 12, 18) });
    const d = file({ uploadedAt: noon(2026, 11, 2) });
    const groups = buildGalleryGroups([c, a, d, b], { now, locale: "en" });

    expect(groups.map((g) => g.key)).toEqual(["2026-12-19", "2026-12-18", "2026-11-02"]);
    expect(groups[0].items.map((f) => f.id)).toEqual([b.id, a.id]);
    expect(countGalleryItems(groups)).toBe(4);
  });

  it("labels today and yesterday, then plain dates", () => {
    const groups = buildGalleryGroups(
      [
        file({ uploadedAt: noon(2026, 12, 19) }),
        file({ uploadedAt: noon(2026, 12, 18) }),
        file({ uploadedAt: noon(2026, 12, 3) }),
        file({ uploadedAt: noon(2025, 12, 3) }),
      ],
      { now, locale: "en" }
    );
    expect(groups[0].label).toBe("Today");
    expect(groups[1].label).toBe("Yesterday");
    expect(groups[2].label).toContain("3");
    expect(groups[3].label).toContain("2025");
  });

  it("localizes the relative labels", () => {
    const groups = buildGalleryGroups([file({ uploadedAt: noon(2026, 12, 19) })], {
      now,
      locale: "pt-BR",
    });
    expect(groups[0].label.toLowerCase()).toBe("hoje");
  });

  it("filters photos and videos and drops everything else", () => {
    const photo = file({ uploadedAt: noon(2026, 12, 19) });
    const video = file({ name: "v.mp4", mime: "video/mp4", uploadedAt: noon(2026, 12, 19) });
    const other = file({ name: "a.pdf", mime: "application/pdf", uploadedAt: noon(2026, 12, 19) });

    const all = buildGalleryGroups([photo, video, other], { now });
    expect(countGalleryItems(all)).toBe(2);
    expect(buildGalleryGroups([photo, video, other], { now, filter: "photos" })[0].items).toEqual([photo]);
    expect(buildGalleryGroups([photo, video, other], { now, filter: "videos" })[0].items).toEqual([video]);
  });

  it("returns no groups when nothing qualifies", () => {
    expect(buildGalleryGroups([], { now })).toEqual([]);
    expect(buildGalleryGroups([file({ trashed: true })], { now })).toEqual([]);
  });

  it("falls back to English when the locale is not supported", () => {
    expect(formatGalleryDayLabel(new Date(now), new Date(now), "not-a-locale")).toBe("Today");
  });
});

describe("takeGalleryItems", () => {
  const now = noon(2026, 12, 19);
  const groups = buildGalleryGroups(
    [
      file({ uploadedAt: noon(2026, 12, 19) }),
      file({ uploadedAt: noon(2026, 12, 19) + 1 }),
      file({ uploadedAt: noon(2026, 12, 18) }),
      file({ uploadedAt: noon(2026, 12, 17) }),
    ],
    { now }
  );

  it("limits the total number of items and drops empty groups", () => {
    expect(countGalleryItems(takeGalleryItems(groups, 3))).toBe(3);
    expect(takeGalleryItems(groups, 3)).toHaveLength(2);
    expect(takeGalleryItems(groups, 1)).toHaveLength(1);
    expect(takeGalleryItems(groups, 0)).toEqual([]);
  });

  it("returns every group untouched when the limit is large enough", () => {
    const all = takeGalleryItems(groups, 100);
    expect(all).toHaveLength(3);
    expect(all[0]).toBe(groups[0]);
  });
});
