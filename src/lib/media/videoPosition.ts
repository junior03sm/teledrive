/**
 * Remembers where each video was left so reopening it continues from there.
 *
 * Positions live in one small JSON map in localStorage, keyed by file id and capped at
 * MAX_ENTRIES (oldest entries are dropped first). Everything is best-effort: when storage is
 * unavailable or corrupt the functions silently behave as if nothing was saved.
 */

const STORAGE_KEY = "teledrive:video-positions:v1";
const MAX_ENTRIES = 200;

/** Positions earlier than this are not worth resuming. */
export const MIN_RESUME_SECONDS = 5;
/** A video left within this many seconds of its end counts as finished. */
export const END_MARGIN_SECONDS = 10;

/** [position seconds, duration seconds, updatedAt epoch ms] */
type Entry = [number, number, number];
type Store = Record<string, Entry>;

function isEntry(value: unknown): value is Entry {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

function readStore(): Store {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: Store = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isEntry(entry)) store[id] = entry;
    }
    return store;
  } catch {
    return {};
  }
}

function writeStore(store: Store): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* quota exceeded or storage disabled: resuming is a convenience only */
  }
}

/** True when `position` is far enough from both ends of the video to be worth resuming. */
export function shouldResume(position: number, duration: number): boolean {
  return (
    Number.isFinite(position) &&
    Number.isFinite(duration) &&
    duration > 0 &&
    position >= MIN_RESUME_SECONDS &&
    position <= duration - END_MARGIN_SECONDS
  );
}

/** Saved position (seconds) to resume `fileId` from, or null when there is nothing to resume. */
export function loadVideoPosition(fileId: string): number | null {
  if (!fileId) return null;
  const entry = readStore()[fileId];
  if (!entry) return null;
  const [position, duration] = entry;
  return shouldResume(position, duration) ? position : null;
}

/**
 * Stores the current position. Positions near the start or the end forget the entry instead,
 * so a finished video starts over the next time it is opened.
 */
export function saveVideoPosition(
  fileId: string,
  position: number,
  duration: number,
  now: number = Date.now()
): void {
  if (!fileId || !Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) {
    return;
  }
  const store = readStore();

  if (!shouldResume(position, duration)) {
    if (fileId in store) {
      delete store[fileId];
      writeStore(store);
    }
    return;
  }

  store[fileId] = [Math.round(position * 10) / 10, Math.round(duration * 10) / 10, now];

  const ids = Object.keys(store);
  if (ids.length > MAX_ENTRIES) {
    ids
      .sort((a, b) => store[a][2] - store[b][2])
      .slice(0, ids.length - MAX_ENTRIES)
      .forEach((id) => {
        delete store[id];
      });
  }
  writeStore(store);
}

export function clearVideoPosition(fileId: string): void {
  if (!fileId) return;
  const store = readStore();
  if (fileId in store) {
    delete store[fileId];
    writeStore(store);
  }
}
