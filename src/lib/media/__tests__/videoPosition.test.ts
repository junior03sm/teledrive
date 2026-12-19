import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  END_MARGIN_SECONDS,
  MIN_RESUME_SECONDS,
  clearVideoPosition,
  loadVideoPosition,
  saveVideoPosition,
  shouldResume,
} from "../videoPosition";

function installMemoryStorage(): Map<string, string> {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  });
  return data;
}

describe("videoPosition", () => {
  let data: Map<string, string>;

  beforeEach(() => {
    vi.unstubAllGlobals();
    data = installMemoryStorage();
  });

  it("decides what is worth resuming", () => {
    expect(shouldResume(MIN_RESUME_SECONDS - 1, 600)).toBe(false);
    expect(shouldResume(MIN_RESUME_SECONDS, 600)).toBe(true);
    expect(shouldResume(600 - END_MARGIN_SECONDS, 600)).toBe(true);
    expect(shouldResume(600 - END_MARGIN_SECONDS + 1, 600)).toBe(false);
    expect(shouldResume(30, 0)).toBe(false);
    expect(shouldResume(Number.NaN, 600)).toBe(false);
    expect(shouldResume(30, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it("round-trips a saved position", () => {
    saveVideoPosition("file-1", 123.456, 900);
    expect(loadVideoPosition("file-1")).toBeCloseTo(123.5, 1);
    expect(loadVideoPosition("other")).toBeNull();
  });

  it("forgets the position once the video is (almost) finished or restarted", () => {
    saveVideoPosition("file-1", 100, 900);
    expect(loadVideoPosition("file-1")).toBe(100);

    saveVideoPosition("file-1", 895, 900);
    expect(loadVideoPosition("file-1")).toBeNull();

    saveVideoPosition("file-1", 100, 900);
    saveVideoPosition("file-1", 1, 900);
    expect(loadVideoPosition("file-1")).toBeNull();
  });

  it("ignores invalid input", () => {
    saveVideoPosition("", 100, 900);
    saveVideoPosition("file-1", Number.NaN, 900);
    saveVideoPosition("file-1", 100, 0);
    expect(data.size).toBe(0);
  });

  it("clears a single entry and keeps the others", () => {
    saveVideoPosition("a", 100, 900);
    saveVideoPosition("b", 200, 900);
    clearVideoPosition("a");
    expect(loadVideoPosition("a")).toBeNull();
    expect(loadVideoPosition("b")).toBe(200);
  });

  it("drops the oldest entries beyond the cap", () => {
    for (let i = 0; i < 205; i += 1) {
      saveVideoPosition(`file-${i}`, 100, 900, 1_000 + i);
    }
    expect(loadVideoPosition("file-0")).toBeNull();
    expect(loadVideoPosition("file-4")).toBeNull();
    expect(loadVideoPosition("file-5")).toBe(100);
    expect(loadVideoPosition("file-204")).toBe(100);
  });

  it("survives corrupt or unavailable storage", () => {
    data.set("teledrive:video-positions:v1", "{not json");
    expect(loadVideoPosition("file-1")).toBeNull();
    saveVideoPosition("file-1", 100, 900);
    expect(loadVideoPosition("file-1")).toBe(100);

    data.set("teledrive:video-positions:v1", JSON.stringify({ x: "nope", y: [1, 2] }));
    expect(loadVideoPosition("x")).toBeNull();
    expect(loadVideoPosition("y")).toBeNull();

    vi.stubGlobal("localStorage", undefined);
    expect(() => saveVideoPosition("file-1", 100, 900)).not.toThrow();
    expect(loadVideoPosition("file-1")).toBeNull();
  });
});
