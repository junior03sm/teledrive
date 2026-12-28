import { describe, expect, it } from "vitest";
import { parseCapturedMedia } from "../cameraCapture";

describe("parseCapturedMedia", () => {
  it("parses finished captures", () => {
    expect(
      parseCapturedMedia(
        '[{"path":"/data/user/0/app/cache/camera/IMG_1.jpg","kind":"photo"},{"path":"/c/VID_1.mp4","kind":"video"}]'
      )
    ).toEqual([
      { path: "/data/user/0/app/cache/camera/IMG_1.jpg", kind: "photo" },
      { path: "/c/VID_1.mp4", kind: "video" },
    ]);
  });

  it("returns nothing for empty or malformed answers", () => {
    expect(parseCapturedMedia("")).toEqual([]);
    expect(parseCapturedMedia("[]")).toEqual([]);
    expect(parseCapturedMedia("not json")).toEqual([]);
    expect(parseCapturedMedia('{"path":"/x"}')).toEqual([]);
    expect(parseCapturedMedia(undefined)).toEqual([]);
    expect(parseCapturedMedia(42)).toEqual([]);
  });

  it("drops entries without a usable path and duplicates, defaulting unknown kinds to photo", () => {
    expect(
      parseCapturedMedia(
        '[{"path":""},{"kind":"video"},{"path":"/a.jpg","kind":"weird"},{"path":"/a.jpg","kind":"photo"},null,7]'
      )
    ).toEqual([{ path: "/a.jpg", kind: "photo" }]);
  });
});
