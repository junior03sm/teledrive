import { useEffect } from "react";
import { toast } from "sonner";
import i18n from "@/i18n";
import { enqueueNativePathsForUpload } from "@/lib/upload/uploadManager";
import {
  installCameraCaptureListener,
  isCameraCaptureAvailable,
  type CameraErrorReason,
} from "@/lib/upload/cameraCapture";

function errorMessage(reason: CameraErrorReason): string {
  if (reason === "no_camera") {
    return i18n.t("messages:upload.cameraUnavailable", {
      defaultValue: "No camera app was found on this device.",
    });
  }
  if (reason === "permission") {
    return i18n.t("messages:upload.cameraPermission", {
      defaultValue: "Camera access was denied. Allow it in the Android app settings.",
    });
  }
  return i18n.t("messages:upload.cameraFailed", {
    defaultValue: "Could not open the camera.",
  });
}

/** Uploads whatever the Android camera flow captured. Renders nothing. */
export function CameraCaptureListener() {
  useEffect(() => {
    if (!isCameraCaptureAvailable()) return;
    return installCameraCaptureListener(
      (media) => {
        void enqueueNativePathsForUpload(media.map((m) => m.path));
      },
      (reason) => toast.error(errorMessage(reason))
    );
  }, []);
  return null;
}
