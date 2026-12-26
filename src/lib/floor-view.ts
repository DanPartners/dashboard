/**
 * Moving about the room in the layout editor (RK, 25 Dec 2026, DAN-305): the
 * owner zooms in on a corner to place things exactly, and moves about while
 * zoomed in. The view is where the room is drawn inside its frame on the
 * screen: `screen = room * z + (x, y)`, in the frame's own pixels, with the
 * room laid out from its top left corner. It is never saved with the plan and
 * nothing of it goes to the cloud.
 *
 * The whole room is as far out as it goes (there is nothing beyond the walls
 * to look at) and four times is as far in; the room always fills its frame,
 * so the owner cannot get lost. A zoom keeps the point under the pointer, or
 * between two fingers, where it is.
 */

export type View = { x: number; y: number; z: number };
type Frame = { width: number; height: number };
type Point = [number, number];

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
/** The sizes the buttons and the keys step through. */
export const ZOOM_STOPS: readonly number[] = [1, 1.5, 2, 3, 4];
export const WHOLE_ROOM: View = { x: 0, y: 0, z: 1 };

const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The view with its zoom inside the limits and the room filling the frame. */
export function clampView(view: View, frame: Frame): View {
  const z = within(view.z, MIN_ZOOM, MAX_ZOOM);
  // `+ 0` so that a room pushed back to its corner is at 0, never at -0.
  return { x: within(view.x, frame.width - frame.width * z, 0) + 0, y: within(view.y, frame.height - frame.height * z, 0) + 0, z };
}

/** The place in the unzoomed room (in the frame's pixels) that is drawn at `point` of the frame. */
export function roomPoint(view: View, point: Point): Point {
  return [(point[0] - view.x) / view.z, (point[1] - view.y) / view.z];
}

/** Zoomed to `z` with the room point under `point` staying under it, as far as the walls allow. */
export function zoomAt(view: View, point: Point, z: number, frame: Frame): View {
  const next = within(z, MIN_ZOOM, MAX_ZOOM);
  const by = next / view.z;
  return clampView({ x: point[0] - (point[0] - view.x) * by, y: point[1] - (point[1] - view.y) * by, z: next }, frame);
}

/** Moved by so many pixels of the screen, as far as the walls allow. */
export function panBy(view: View, dx: number, dy: number, frame: Frame): View {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, frame);
}

/** A wheel's turn in pixels: a mouse may send lines or pages instead. */
export function wheelPixels(event: { deltaX: number; deltaY: number; deltaMode: number }, pageHeight: number): { dx: number; dy: number } {
  const by = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1;
  return { dx: event.deltaX * by, dy: event.deltaY * by };
}

/** How much one pinch or Ctrl and wheel event zooms: gently, however hard the wheel is spun. */
export function pinchFactor(deltaY: number): number {
  return Math.exp(-within(deltaY, -30, 30) * 0.01);
}

/** The next size in or out for a button or a key. */
export function nextStop(z: number, way: 1 | -1): number {
  if (way === 1) return ZOOM_STOPS.find((stop) => stop > z + 1e-6) ?? MAX_ZOOM;
  return [...ZOOM_STOPS].reverse().find((stop) => stop < z - 1e-6) ?? MIN_ZOOM;
}

/** Two fingers: the zoom follows how far apart they are, and the room point between them stays between them. */
export function pinched(view: View, from: { mid: Point; apart: number }, to: { mid: Point; apart: number }, frame: Frame): View {
  const z = within(from.apart > 0 ? (view.z * to.apart) / from.apart : view.z, MIN_ZOOM, MAX_ZOOM);
  const by = z / view.z;
  return clampView({ x: to.mid[0] - (from.mid[0] - view.x) * by, y: to.mid[1] - (from.mid[1] - view.y) * by, z }, frame);
}

export function zoomPercent(z: number): number {
  return Math.round(z * 100);
}
