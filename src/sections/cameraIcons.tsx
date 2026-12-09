import { ChevronsDown, ChevronsLeft, ChevronsRight, ChevronsUp, Focus, Footprints, Lock, Orbit, Vibrate, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";

/** An icon for each camera movement of CAMERAS (sceneJobs.ts): arrows for pans and tilts, magnifiers for zooms. */
export const CAMERA_ICONS: Record<string, LucideIcon> = {
  static: Lock,
  "pan-left": ChevronsLeft,
  "pan-right": ChevronsRight,
  "tilt-up": ChevronsUp,
  "tilt-down": ChevronsDown,
  "zoom-in": ZoomIn,
  "zoom-out": ZoomOut,
  "dolly-in": Focus,
  tracking: Footprints,
  handheld: Vibrate,
  orbit: Orbit,
};

export function CameraIcon({ id, size = 16 }: { id: string | undefined; size?: number }) {
  const Icon = id ? CAMERA_ICONS[id] : undefined;
  return Icon ? <Icon size={size} aria-hidden /> : null;
}
