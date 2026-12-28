/**
 * Camera capture on Android: the native side (MainActivity) opens the camera app, stores the result
 * in the app cache and hands the finished file back through `takeCapturedMedia()`. From there it is
 * uploaded like any other local file.
 */
import { getPlatform } from "@/lib/platform";

export type CameraKind = "photo" | "video";

export interface CapturedMedia {
  path: string;
  kind: CameraKind;
}

export type CameraErrorReason = "no_camera" | "permission" | "error";

interface CameraBridge {
  captureMedia?: (kind: string) => string;
  takeCapturedMedia?: () => string;
}

export const CAMERA_CAPTURED_EVENT = "merlintech:camera-captured";
export const CAMERA_ERROR_EVENT = "merlintech:camera-error";

function getBridge(): CameraBridge | null {
  if (typeof window === "undefined") return null;
  if (getPlatform() !== "android") return null;
  return (window as unknown as { TeleDriveAndroidStorage?: CameraBridge }).TeleDriveAndroidStorage ?? null;
}

/** True only inside the Android app build that includes the camera bridge. */
export function isCameraCaptureAvailable(): boolean {
  const bridge = getBridge();
  return !!bridge && typeof bridge.captureMedia === "function" && typeof bridge.takeCapturedMedia === "function";
}

/** Opens the camera app. The result is delivered later via `CAMERA_CAPTURED_EVENT`. */
export function startCameraCapture(kind: CameraKind): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.captureMedia !== "function") return false;
  try {
    return bridge.captureMedia(kind) === "started";
  } catch {
    return false;
  }
}

/** Parses the bridge's JSON answer, dropping anything malformed. */
export function parseCapturedMedia(raw: unknown): CapturedMedia[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: CapturedMedia[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    const path = (item as { path?: unknown })?.path;
    const kind = (item as { kind?: unknown })?.kind;
    if (typeof path !== "string" || path.trim() === "" || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, kind: kind === "video" ? "video" : "photo" });
  }
  return out;
}

/** Takes (and clears) the captures the native side has finished since the last call. */
export function takeCapturedMedia(): CapturedMedia[] {
  const bridge = getBridge();
  if (!bridge || typeof bridge.takeCapturedMedia !== "function") return [];
  try {
    return parseCapturedMedia(bridge.takeCapturedMedia());
  } catch {
    return [];
  }
}

/**
 * Calls `onCaptured` with the files of every finished capture. The native event is only a nudge:
 * captures are also collected on mount and when the app regains focus, so a capture is not lost
 * if the web layer was paused or recreated while the camera app was open.
 */
export function installCameraCaptureListener(
  onCaptured: (media: CapturedMedia[]) => void,
  onError?: (reason: CameraErrorReason) => void
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const collect = () => {
    const media = takeCapturedMedia();
    if (media.length > 0) onCaptured(media);
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") collect();
  };
  const onNativeError = (event: Event) => {
    const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
    onError?.(reason === "no_camera" || reason === "permission" ? reason : "error");
  };

  window.addEventListener(CAMERA_CAPTURED_EVENT, collect);
  window.addEventListener(CAMERA_ERROR_EVENT, onNativeError);
  window.addEventListener("focus", collect);
  document.addEventListener("visibilitychange", onVisibility);
  collect();

  return () => {
    window.removeEventListener(CAMERA_CAPTURED_EVENT, collect);
    window.removeEventListener(CAMERA_ERROR_EVENT, onNativeError);
    window.removeEventListener("focus", collect);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
