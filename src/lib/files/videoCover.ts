/**
 * Cover frames for videos that Telegram has no thumbnail for (typically large videos).
 *
 * Instead of downloading the whole video, only the bytes the player asks for are fetched: the
 * hidden `<video>` reads through the `tdstream://` protocol (see media_stream.rs) from a range
 * download that starts at the beginning of the file and, when the player asks for bytes far ahead
 * (an MP4 whose index sits at the end), jumps there. The frame is captured as a small JPEG.
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { streamRangeToLocalPath } from "../telegram/downloader";
import { discardDownloadFile } from "../storage/downloadStreamWriter";
import { getFileExtension } from "./fileUtils";
import { isStreamCoverCandidate } from "./thumbnails";
import type { TeleFile } from "../types";

const LOOKBACK_BYTES = 2 * 1024 * 1024;
const ALIGN_BYTES = 512 * 1024;
const RUNWAY_BYTES = 8 * 1024 * 1024;
export const STREAM_COVER_TIMEOUT_MS = 45_000;

/** Name of the scratch file in the preview cache (distinct from the player's own cache entry). */
export function coverScratchKey(file: Pick<TeleFile, "channelId" | "messageId" | "name">): string {
  const safeChannel = String(file.channelId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  const ext = getFileExtension(file.name) || "mp4";
  return `cover_${safeChannel}_${file.messageId}.${ext}`;
}

/** First byte of the range download to start for a request at `needStart`. */
export function rangeStartFor(needStart: number): number {
  return Math.max(0, Math.floor((needStart - LOOKBACK_BYTES) / ALIGN_BYTES) * ALIGN_BYTES);
}

/**
 * Captures one frame of the video as JPEG bytes using `render(src)` (which loads `src` in a
 * hidden `<video>`). Resolves null if the video cannot be decoded or takes too long.
 */
export async function generateStreamedVideoCover(
  file: TeleFile,
  render: (src: string) => Promise<Uint8Array | null>,
  isCancelled: () => boolean
): Promise<Uint8Array | null> {
  if (!isStreamCoverCandidate(file) || isCancelled()) return null;

  const key = coverScratchKey(file);
  const targetPath = await invoke<string>("get_preview_cache_path", { fileName: key });

  let stopped = false;
  let active: { start: number; written: number; abort: AbortController } | null = null;
  const gapPaths = new Set<string>();
  const runs = new Set<Promise<unknown>>();
  let unlisten: (() => void) | null = null;

  const begin = (needStart: number) => {
    const start = rangeStartFor(needStart);
    const ac = new AbortController();
    const gapPath = `${targetPath}.gap-${start}`;
    const entry = { start, written: 0, abort: ac };
    active = entry;
    gapPaths.add(gapPath);
    const run: Promise<unknown> = streamRangeToLocalPath({
      channelId: file.channelId,
      messageId: file.messageId,
      targetPath: gapPath,
      startOffset: start,
      signal: ac.signal,
      onWritten: (n) => {
        entry.written = n;
      },
    })
      .catch(() => {
        if (active === entry) active = null;
      })
      .finally(() => {
        runs.delete(run);
      });
    runs.add(run);
  };

  const onNeed = (needStart: number) => {
    if (stopped || !(needStart >= 0) || needStart >= file.size) return;
    const cur = active;
    if (cur && !cur.abort.signal.aborted) {
      if (needStart >= cur.start && needStart < cur.start + cur.written + RUNWAY_BYTES) return;
      cur.abort.abort();
    }
    begin(needStart);
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    active?.abort.abort();
    active = null;
    unlisten?.();
    unlisten = null;
    const paths = Array.from(gapPaths);
    gapPaths.clear();
    void Promise.allSettled(Array.from(runs)).then(() =>
      Promise.allSettled(paths.map((p) => discardDownloadFile(p)))
    );
  };

  try {
    unlisten = await listen<{ name: string; start: number }>("tdstream-need", (event) => {
      if (event.payload?.name !== key) return;
      onNeed(Number(event.payload.start));
    });
    if (stopped || isCancelled()) return null;

    onNeed(0);
    const mime = file.mime && file.mime.startsWith("video/") ? file.mime : "video/mp4";
    const src =
      `${convertFileSrc(key, "tdstream")}` + `?size=${file.size}&mime=${encodeURIComponent(mime)}`;

    return await Promise.race([
      render(src),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), STREAM_COVER_TIMEOUT_MS)),
    ]);
  } catch {
    return null;
  } finally {
    stop();
  }
}
