"use client";

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  Copy,
  Magnet,
  Maximize,
  Plus,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { roomChoices, saveFloorPlan, type FloorPlan, type TableNow } from "@/lib/floor";
import {
  addPiece,
  addTable,
  arrowStep,
  boundsOf,
  boxOf,
  change,
  changed,
  copyOf,
  lineUp,
  moveMany,
  pickedBy,
  remove,
  removeMany,
  rename,
  setLabel,
  setRect,
  setRound,
  setSeats,
  shifted,
  spaceOut,
  startDraft,
  undo,
  type Arrow,
  type Draft,
  type LineUp,
  type PieceRef,
} from "@/lib/floor-draft";
import { placeBeside } from "@/lib/floor-layout";
import { MAX_LABEL_CHARS, MAX_TABLE_CHARS, ROOM_LENGTH, ROOM_WIDTH, percentOf, piecesIn, roomRects, tablesIn, type Rect } from "@/lib/floor-room";
import { LOCK_PIXELS, constrain, marksOn, resized, snapDistance, snapMove, snapPixels, snapResize, type Handle, type Held, type Snapped } from "@/lib/floor-snap";
import { MAX_ZOOM, MIN_ZOOM, WHOLE_ROOM, clampView, nextStop, panBy, pinchFactor, pinched, wheelPixels, zoomAt, zoomPercent, type View } from "@/lib/floor-view";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { same } from "@/lib/own-changes";
import { askLeave } from "@/lib/unsaved";
import { useDock } from "@/lib/use-dock";
import { useUnsaved } from "./leave-guard";
import { trackTabClass } from "./button-style";
import { Button, buttonClass } from "./ui";

/**
 * The layout editor (RK, 14 Dec 2026, DAN-155): the owner lays out each room
 * of the floor plan. Tables and the room's other pieces (a bar, a wall, a
 * door) are rectangles: drag one to move it, pull an edge or a corner to
 * size it, tap it for its name or label, round or square, copy and delete.
 * Pieces snap to each other and to the room while Snap is on (kept on this
 * device); Ctrl, Command or Alt held skips it, Shift keeps a move to one way
 * and a corner pull to the piece's proportions, Escape puts the piece back
 * (DAN-305). Arrow keys nudge the chosen one
 * (Shift for further), Delete takes it off, Undo steps back. Nothing is saved
 * until Save layout. Tablets and computers only: a phone's screen is too small to
 * place things well.
 *
 * Several at once (RK, 15 Dec 2026, DAN-156): a box dragged on bare floor
 * picks everything it touches, Shift (or Ctrl or Cmd) and a click adds or
 * takes one away, Ctrl or Cmd and A picks the whole room. A picked group
 * moves as one block and snaps by its outline; a bar lines it up, spaces it
 * evenly or deletes it (tables with open orders stay).
 *
 * Moving about the room (RK, 25 Dec 2026, DAN-305; see floor-view): a pinch,
 * or the wheel with Ctrl or Command, zooms in on the point under the pointer
 * or between the fingers; zoomed in, two fingers or the wheel move about, and
 * so does a drag on bare floor (Shift and a drag still draws the box), Space
 * and a drag, or the middle button. Plus and minus step in and out, 0 shows
 * the whole room, the arrows move about when nothing is picked. The view is
 * this screen's only: it is not in the draft and never saved.
 */

const SNAP_KEY = "dan.floorSnap";
/** A press that moves less than this is a tap. */
const TAP_PIXELS = 3;
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSOR: Record<Handle, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" };
const PICKS: CopyKey[] = ["floorLayoutBar", "floorLayoutKitchen", "floorLayoutWall", "floorLayoutDoor"];
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
/** An arrow key moves the view this many pixels when nothing is picked. */
const PAN_STEP = 48;
/** Keys that change how a drag behaves while they are held. */
const HELD_KEYS: readonly string[] = ["Shift", "Control", "Meta", "Alt"];
const LINE_UPS: { side: LineUp; icon: LucideIcon; label: CopyKey }[] = [
  { side: "left", icon: AlignStartVertical, label: "floorLayoutLeft" },
  { side: "centre", icon: AlignCenterVertical, label: "floorLayoutCentre" },
  { side: "right", icon: AlignEndVertical, label: "floorLayoutRight" },
  { side: "top", icon: AlignStartHorizontal, label: "floorLayoutTop" },
  { side: "middle", icon: AlignCenterHorizontal, label: "floorLayoutMiddle" },
  { side: "bottom", icon: AlignEndHorizontal, label: "floorLayoutBottom" },
];
const SPACES: { axis: "across" | "down"; icon: LucideIcon; label: CopyKey }[] = [
  { axis: "across", icon: AlignHorizontalSpaceBetween, label: "floorLayoutAcross" },
  { axis: "down", icon: AlignVerticalSpaceBetween, label: "floorLayoutDown" },
];
const TOOL = buttonClass("neutral", "icon");

function readSnap(): boolean {
  try {
    return window.localStorage.getItem(SNAP_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeSnap(on: boolean) {
  try {
    window.localStorage.setItem(SNAP_KEY, on ? "on" : "off");
  } catch {
    // Kept for this visit only.
  }
}

/** A table or piece as the room shows it. */
type Item = { ref: PieceRef; rect: Rect; round: boolean; name: string | null; label: string | null; busy: boolean; seats: number | null };

/**
 * A press until the finger or mouse lets go: on a table, a piece or a handle
 * (moving the group it belongs to, or sizing one), or on bare floor to draw a
 * box. `toggle` is a press with Shift, Ctrl or Cmd: it adds or takes away one.
 */
type ItemPress = {
  what: "item";
  ref: PieceRef;
  mode: "move" | Handle;
  group: { ref: PieceRef; rect: Rect }[];
  toggle: boolean;
  x: number;
  y: number;
  id: number;
  scale: number;
  moved: boolean;
  /** Where the pointer is now, so a key pressed mid-drag can work the drag out again. */
  lastX: number;
  lastY: number;
  pointerType: string;
  /** What the last move snapped to, so it holds a little longer than it catches. */
  held: Held | null;
};
type Press =
  | ItemPress
  | { what: "box"; from: { x: number; y: number }; left: number; top: number; add: boolean; x: number; y: number; id: number; scale: number; moved: boolean }
  /** A drag that moves the view, from where the view was. */
  | { what: "pan"; from: View; x: number; y: number; id: number; moved: boolean };
/** The keys held during a drag: Shift, and any of those that switch snapping off. */
type Mods = { shift: boolean; off: boolean };
const modsOf = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): Mods => ({ shift: event.shiftKey, off: event.ctrlKey || event.metaKey || event.altKey });

/** A drag before it lands: where each moving one is, how far the group went, and what it lines up with. */
type Live = Snapped & { rects: Record<string, Rect>; step: { dx: number; dy: number } };

/** Room units as a share of the room's width or length, for drawing. */
const across = (units: number) => `${(units / ROOM_WIDTH) * 100}%`;
const down = (units: number) => `${(units / ROOM_LENGTH) * 100}%`;

const sameRef = (a: PieceRef | null, b: PieceRef | null) => Boolean(a && b && a.kind === b.kind && a.id === b.id);
const keyOf = (ref: PieceRef) => `${ref.kind}:${ref.id}`;
const plain = (rect: Rect): Snapped => ({ rect, guides: [], gaps: [], sizes: [], held: { x: null, y: null } });
/** The number in a guide's small label, on ink so it reads over the floor and over a table. */
const PILL = "rounded-small bg-ink px-1 text-xs leading-[1.125rem] font-semibold whitespace-nowrap text-paper-raised tabular-nums";

export function FloorLayoutEditor({ plan, now, cloud, onSaved, onCancel }: { plan: FloorPlan; now: TableNow[]; cloud: { url: string; token: string }; onSaved: (plan: FloorPlan) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const dock = useDock<HTMLDivElement>();
  const [draft, setDraft] = useState<Draft>(() => startDraft(plan));
  const rooms = useMemo(() => {
    const listed = roomChoices(draft.plan, []).filter((choice) => !choice.offPlan);
    return listed.length > 0 ? listed : [{ key: "none", area: null, offPlan: false }];
  }, [draft.plan]);
  const [roomKey, setRoomKey] = useState<string>(() => rooms[0].key);
  const room = rooms.some((choice) => choice.key === roomKey) ? roomKey : rooms[0].key;
  const [snap, setSnap] = useState(readSnap);
  const [picked, setPicked] = useState<PieceRef[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [roomPx, setRoomPx] = useState(0);
  // Where the room is drawn in its frame (zoom and place). Never part of the draft.
  const [view, setView] = useState<View>(WHOLE_ROOM);
  const [glide, setGlide] = useState(false);
  const [said, setSaid] = useState("");
  const viewRef = useRef<View>(WHOLE_ROOM);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const press = useRef<Press | null>(null);
  const liveRef = useRef<Live | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ mid: [number, number]; apart: number } | null>(null);
  const space = useRef(false);
  // The plan this editor began from (DAN-211, text 35): while nothing is changed here it follows the shop's plan, and a save says which version it changed.
  const [began, setBegan] = useState<FloorPlan>(plan);
  const dirty = changed(draft, began);
  if (plan !== began && !dirty) {
    setBegan(plan);
    if (!same(plan, began)) setDraft(startDraft(plan));
  }
  const busyIds = useMemo(() => new Set(now.filter((entry) => entry.busy && entry.tableId).map((entry) => entry.tableId!)), [now]);

  /** The frame on the screen now, for the handlers. */
  const frameNow = () => frameRef.current?.getBoundingClientRect() ?? null;
  // A step from a button or a key glides; a hand on the room is followed as it is.
  const show = useCallback((next: View, gliding = false) => {
    viewRef.current = next;
    setView(next);
    setGlide(gliding);
  }, []);

  // The frame's width on the screen, for the menu; the view stays inside a frame that changed size.
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const frame = el.getBoundingClientRect();
      setRoomPx(frame.width);
      if (frame.width > 0) show(clampView(viewRef.current, frame));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [show]);

  const zoomTo = useCallback(
    (z: number) => {
      const frame = frameNow();
      if (!frame || press.current) return;
      const next = zoomAt(viewRef.current, [frame.width / 2, frame.height / 2], z, frame);
      show(next, true);
      setSaid(t("floorLayoutZoom").replace("{n}", String(zoomPercent(next.z))));
    },
    [show, t],
  );

  // The wheel and the pinch belong to the room, not the page: a listener of our own on the frame,
  // not passive, because React's onWheel cannot stop the browser from zooming the whole page.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      const frame = el.getBoundingClientRect();
      const now = viewRef.current;
      const { dx, dy } = wheelPixels(event, frame.height);
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (!press.current) show(zoomAt(now, [event.clientX - frame.left, event.clientY - frame.top], now.z * pinchFactor(dy), frame));
        return;
      }
      // With the whole room in view there is nowhere to go, so the page scrolls as it always did.
      if (now.z <= MIN_ZOOM) return;
      event.preventDefault();
      if (press.current) return;
      show(event.shiftKey && dx === 0 ? panBy(now, -dy, 0, frame) : panBy(now, -dx, -dy, frame));
    };
    // Safari on a Mac sends a trackpad's pinch as gesture events of its own.
    let from = 1;
    const gestureStart = (event: Event) => {
      event.preventDefault();
      from = viewRef.current.z;
    };
    const gestureChange = (event: Event) => {
      event.preventDefault();
      const frame = el.getBoundingClientRect();
      const gesture = event as Event & { scale?: number; clientX?: number; clientY?: number };
      if (press.current || typeof gesture.scale !== "number") return;
      show(zoomAt(viewRef.current, [(gesture.clientX ?? frame.left + frame.width / 2) - frame.left, (gesture.clientY ?? frame.top + frame.height / 2) - frame.top], from * gesture.scale, frame));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gestureStart);
    el.addEventListener("gesturechange", gestureChange);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gestureStart);
      el.removeEventListener("gesturechange", gestureChange);
    };
  }, [show]);

  const items = useMemo<Item[]>(() => {
    const tables = tablesIn(draft.plan, room);
    const pieces = piecesIn(draft.plan, room);
    const rects = roomRects(tables, pieces);
    return [
      ...pieces.map((piece) => ({ ref: { kind: "piece" as const, id: piece.id }, rect: { x: piece.x, y: piece.y, width: piece.width, length: piece.length }, round: false, name: null, label: piece.label, busy: false, seats: null })),
      ...tables.map((table, index) => ({ ref: { kind: "table" as const, id: table.id }, rect: rects[index], round: rects[index].round, name: table.name, label: null, busy: busyIds.has(table.id), seats: table.seats ?? null })),
    ];
  }, [draft.plan, room, busyIds]);
  // What is picked and still in this room (an Undo can take one away).
  const pickedItems = useMemo(() => items.filter((item) => picked.some((ref) => sameRef(ref, item.ref))), [items, picked]);
  const pickedRefs = useMemo(() => pickedItems.map((item) => item.ref), [pickedItems]);
  const isPicked = (ref: PieceRef) => pickedRefs.some((entry) => sameRef(entry, ref));
  const chosenItem = pickedItems.length === 1 ? pickedItems[0] : null;
  const rectOf = (item: Item) => live?.rects[keyOf(item.ref)] ?? item.rect;

  const apply = useCallback((next: (plan: FloorPlan) => FloorPlan) => setDraft((current) => change(current, next(current.plan))), []);
  // A step back closes the menu, so it never shows what was undone.
  const stepBack = useCallback(() => {
    setDraft(undo);
    setMenuOpen(false);
  }, []);

  // Delete takes off what is picked, except tables with open orders, and says how many stayed.
  const removeAll = useCallback(
    (refs: PieceRef[]) => {
      const kept = removeMany(draft.plan, refs, busyIds).kept;
      setDraft((current) => change(current, removeMany(current.plan, refs, busyIds).plan));
      setNote(kept > 0 ? t("floorLayoutKept").replace("{n}", String(kept)) : null);
      setPicked(refs.filter((ref) => ref.kind === "table" && busyIds.has(ref.id)));
      setMenuOpen(false);
    },
    [draft.plan, busyIds, t],
  );

  // The keys for what is picked: arrows move it (further with Shift), Delete takes it off, Escape lets go.
  const keyOn = useCallback(
    (key: string, far: boolean, refs: PieceRef[]): boolean => {
      if (ARROWS.includes(key)) {
        const { dx, dy } = arrowStep(key as Arrow, far);
        apply((next) => moveMany(next, refs, dx, dy));
        setPicked(refs);
        // Says where it now is, once (DAN-305).
        const rects = items.filter((item) => refs.some((ref) => sameRef(ref, item.ref))).map((item) => item.rect);
        if (rects.length > 0) {
          const bounds = boundsOf(rects);
          const step = shifted(rects, dx, dy);
          setSaid(t("floorLayoutMovedTo").replace("{x}", String(bounds.x + step.dx)).replace("{y}", String(bounds.y + step.dy)));
        }
      } else if (key === "Delete" || key === "Backspace") {
        removeAll(refs);
      } else if (key === "Escape") {
        setPicked([]);
        setMenuOpen(false);
      } else {
        return false;
      }
      return true;
    },
    [apply, removeAll, items, t],
  );

  // Leaving with changes asks first, by the dashboard's one question (DAN-211, text 25); the browser's Back closes the editor, asked the same way.
  useUnsaved(dirty, onCancel);

  const begin = (event: React.PointerEvent<HTMLElement>, item: Item, mode: "move" | Handle) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.stopPropagation();
    const width = roomRef.current?.getBoundingClientRect().width ?? roomPx;
    if (!width) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Without capture the drag still follows while the pointer stays over the room.
    }
    const toggle = mode === "move" && (event.shiftKey || event.ctrlKey || event.metaKey);
    // Dragging one of a picked group moves the whole group; anything else moves or sizes just that one.
    const together = mode === "move" && !toggle && pickedItems.length > 1 && isPicked(item.ref);
    const group = together ? pickedItems.map((entry) => ({ ref: entry.ref, rect: entry.rect })) : [{ ref: item.ref, rect: item.rect }];
    press.current = { what: "item", ref: item.ref, mode, group, toggle, x: event.clientX, y: event.clientY, id: event.pointerId, scale: ROOM_WIDTH / width, moved: false, lastX: event.clientX, lastY: event.clientY, pointerType: event.pointerType, held: null };
  };

  /** A drag that moves the view: on bare floor when zoomed in, anywhere with Space or the middle button. */
  const beginPan = (event: React.PointerEvent<HTMLElement>) => {
    try {
      frameRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Without capture the view still follows while the pointer stays over the room.
    }
    press.current = { what: "pan", from: viewRef.current, x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    setGlide(false);
    setMenuOpen(false);
  };

  // Before a table or the floor hears of a press: a second finger makes it two fingers moving
  // and pinching the view (the first finger's drag is put back), and Space or the middle button
  // moves the view from anywhere. So a press moves a table or the view, never both.
  const pressFirst = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.current.size >= 2) {
        event.stopPropagation();
        if (press.current?.what === "pan") show(press.current.from);
        cancelPress();
        pinch.current = fingers();
      }
      return;
    }
    if (event.pointerType === "mouse" && (event.button === 1 || (event.button === 0 && space.current))) {
      event.stopPropagation();
      event.preventDefault();
      beginPan(event);
    }
  };

  /** The first two fingers on the room: the point between them, in the frame, and how far apart they are. */
  const fingers = (): { mid: [number, number]; apart: number } | null => {
    const frame = frameNow();
    const [a, b] = [...touches.current.values()];
    if (!frame || !a || !b) return null;
    return { mid: [(a.x + b.x) / 2 - frame.left, (a.y + b.y) / 2 - frame.top], apart: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  const moveFirst = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch" || !touches.current.has(event.pointerId)) return;
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const from = pinch.current;
    const to = fingers();
    const frame = frameNow();
    if (!from || !to || !frame) return;
    event.stopPropagation();
    show(pinched(viewRef.current, from, to, frame));
    pinch.current = to;
  };

  const liftFirst = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    touches.current.delete(event.pointerId);
    if (pinch.current) {
      // A finger of the two lifted: the other does not start dragging what is under it.
      event.stopPropagation();
      pinch.current = touches.current.size >= 2 ? fingers() : null;
    }
  };

  // A press on bare floor starts a box; a tap there lets go of what is picked.
  const beginBox = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // Zoomed in, a drag on bare floor moves about the room; with Shift it draws the box, as with the whole room in view.
    if (viewRef.current.z > MIN_ZOOM && !event.shiftKey) {
      beginPan(event);
      return;
    }
    const frame = event.currentTarget.getBoundingClientRect();
    if (!frame.width) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The box still follows while the pointer stays over the room.
    }
    const scale = ROOM_WIDTH / frame.width;
    press.current = {
      what: "box",
      from: { x: (event.clientX - frame.left) * scale, y: (event.clientY - frame.top) * scale },
      left: frame.left,
      top: frame.top,
      add: event.shiftKey || event.ctrlKey || event.metaKey,
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
      scale,
      moved: false,
    };
    setMenuOpen(false);
  };

  const pointAt = (current: Extract<Press, { what: "box" }>, event: React.PointerEvent<HTMLElement>) => ({ x: (event.clientX - current.left) * current.scale, y: (event.clientY - current.top) * current.scale });

  /**
   * Where a dragged table, piece or handle is now, worked out from where the press began and
   * where the pointer truly is (never from the last snapped place), with the keys held now.
   */
  const track = (current: ItemPress, mods: Mods) => {
    const dx = (current.lastX - current.x) * current.scale;
    const dy = (current.lastY - current.y) * current.scale;
    const moving = new Set(current.group.map((entry) => keyOf(entry.ref)));
    const others = items.filter((item) => !moving.has(keyOf(item.ref))).map((item) => item.rect);
    const snapping = snap && !mods.off;
    // The same few pixels on the screen at every zoom: more under a finger, and a little more to let go.
    const reach = snapPixels(current.pointerType);
    const onScreen = ROOM_WIDTH / current.scale;
    const distance = snapDistance(onScreen, reach.catch);
    const more = { release: snapDistance(onScreen, reach.letGo), held: current.held };
    let next: Live;
    if (current.mode === "move") {
      // One piece or a group: its outline moves, snaps, and stays in the room as a whole.
      const kept = mods.shift ? constrain(dx, dy, LOCK_PIXELS * current.scale) : { dx, dy, axis: null };
      const rects = current.group.map((entry) => entry.rect);
      const bounds = boundsOf(rects);
      const rough = shifted(rects, kept.dx, kept.dy);
      const target = { ...bounds, x: bounds.x + rough.dx, y: bounds.y + rough.dy };
      const snapped = snapping ? snapMove(target, others, distance, { ...more, lock: kept.axis }) : plain(target);
      const step = shifted(rects, snapped.rect.x - bounds.x, snapped.rect.y - bounds.y);
      next = {
        ...snapped,
        rect: { ...bounds, x: bounds.x + step.dx, y: bounds.y + step.dy },
        step,
        rects: Object.fromEntries(current.group.map(({ ref, rect }) => [keyOf(ref), { ...rect, x: rect.x + step.dx, y: rect.y + step.dy }])),
      };
    } else {
      const start = current.group[0].rect;
      const sized = snapping
        ? snapResize(start, current.mode, dx, dy, others, distance, { ...more, keep: mods.shift })
        : mods.shift
          ? plain(snapResize(start, current.mode, dx, dy, [], 0, { keep: true }).rect)
          : plain(resized(start, current.mode, dx, dy));
      next = { ...sized, step: { dx: 0, dy: 0 }, rects: { [keyOf(current.ref)]: sized.rect } };
    }
    current.held = snapping ? next.held : null;
    liveRef.current = next;
    setLive(next);
  };

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    const dxPx = event.clientX - current.x;
    const dyPx = event.clientY - current.y;
    if (!current.moved && Math.hypot(dxPx, dyPx) < TAP_PIXELS) return;
    current.moved = true;
    if (current.what === "pan") {
      const frame = frameNow();
      if (frame) show(panBy(current.from, dxPx, dyPx, frame));
      return;
    }
    if (current.what === "box") {
      setBox(boxOf(current.from, pointAt(current, event)));
      return;
    }
    current.lastX = event.clientX;
    current.lastY = event.clientY;
    track(current, modsOf(event));
  };

  const end = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    press.current = null;
    if (current.what === "pan") {
      // A tap on bare floor lets go of what is picked, as with the whole room in view.
      if (!current.moved && (event.pointerType !== "mouse" || (event.button === 0 && !space.current))) setPicked([]);
      return;
    }
    if (current.what === "box") {
      setBox(null);
      if (current.moved) {
        const boxed = pickedBy(boxOf(current.from, pointAt(current, event)), items);
        setPicked(current.add ? [...pickedRefs, ...boxed.filter((ref) => !isPicked(ref))] : boxed);
      } else if (!current.add) {
        setPicked([]);
      }
      return;
    }
    const landed = liveRef.current;
    liveRef.current = null;
    setLive(null);
    const refs = current.group.map((entry) => entry.ref);
    if (current.moved && landed) {
      if (current.mode === "move") apply((next) => moveMany(next, refs, landed.step.dx, landed.step.dy));
      else apply((next) => setRect(next, current.ref, landed.rect));
      setPicked(refs);
      setMenuOpen(false);
      // Says where it landed, once (DAN-305).
      setSaid(t("floorLayoutMovedTo").replace("{x}", String(landed.rect.x)).replace("{y}", String(landed.rect.y)));
    } else if (current.toggle) {
      setPicked(isPicked(current.ref) ? pickedRefs.filter((ref) => !sameRef(ref, current.ref)) : [...pickedRefs, current.ref]);
      setMenuOpen(false);
    } else if (current.mode === "move") {
      // A tap picks just this one and opens (or closes) its menu.
      setMenuOpen((open) => (chosenItem && sameRef(chosenItem.ref, current.ref) ? !open : true));
      setPicked([current.ref]);
    }
  };

  const cancelPress = () => {
    press.current = null;
    liveRef.current = null;
    setLive(null);
    setBox(null);
  };

  // Keys anywhere on the page, unless a field has them: Ctrl or Cmd and Z steps back, with A picks the
  // whole room; the arrows, Delete and Escape act on what is picked, so a box pick needs no focus.
  // Set again after every draw, so the keys reach the drag as it is now.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.closest("input, textarea");
      if (field || event.defaultPrevented) return;
      const current = press.current;
      if (current) {
        // Mid-drag: Escape puts everything back where it was; Shift, Ctrl, Command and Alt change
        // the drag at once, without waiting for the pointer to move; no other key does anything.
        if (event.key === "Escape") {
          event.preventDefault();
          if (current.what === "pan") show(current.from);
          cancelPress();
        } else if (HELD_KEYS.includes(event.key) && current.what === "item" && current.moved) {
          track(current, modsOf(event));
        }
        return;
      }
      const onButton = event.target instanceof HTMLElement && event.target.closest("button, a, [role='switch']");
      if (event.key === " " && !onButton) {
        // Space held: a drag anywhere moves the view. Not on a button, which Space presses.
        event.preventDefault();
        space.current = true;
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          zoomTo(nextStop(viewRef.current.z, 1));
          return;
        }
        if (event.key === "-" || event.key === "_") {
          event.preventDefault();
          zoomTo(nextStop(viewRef.current.z, -1));
          return;
        }
        if (event.code === "Digit0" || (event.shiftKey && event.code === "Digit1")) {
          event.preventDefault();
          zoomTo(MIN_ZOOM);
          return;
        }
      }
      if (event.ctrlKey || event.metaKey) {
        const letter = event.key.toLowerCase();
        if (letter === "z") {
          event.preventDefault();
          stepBack();
        } else if (letter === "a") {
          event.preventDefault();
          setPicked(items.map((item) => item.ref));
          setMenuOpen(false);
        }
      } else if (pickedRefs.length > 0 && keyOn(event.key, event.shiftKey, pickedRefs)) {
        event.preventDefault();
      } else if (pickedRefs.length === 0 && ARROWS.includes(event.key) && viewRef.current.z > MIN_ZOOM) {
        // Nothing picked: the arrows move about the room.
        const frame = frameNow();
        if (!frame) return;
        event.preventDefault();
        const { dx, dy } = arrowStep(event.key as Arrow, false);
        show(panBy(viewRef.current, -Math.sign(dx) * PAN_STEP, -Math.sign(dy) * PAN_STEP, frame), true);
      }
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === " ") space.current = false;
      const current = press.current;
      if (HELD_KEYS.includes(event.key) && current?.what === "item" && current.moved) track(current, modsOf(event));
    };
    // A Space let go while another window had the keys is not left held.
    const away = () => {
      space.current = false;
    };
    document.addEventListener("keydown", key);
    document.addEventListener("keyup", keyUp);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", away);
    };
  });

  // A focused table or piece takes the keys for its group, or for itself when it is not picked.
  const keys = (event: React.KeyboardEvent<HTMLElement>, item: Item) => {
    // Mid-drag the keys belong to the drag (Escape puts it back).
    if (press.current) return;
    if (event.ctrlKey || event.metaKey) return;
    const refs = pickedRefs.length > 1 && isPicked(item.ref) ? pickedRefs : [item.ref];
    if (keyOn(event.key, event.shiftKey, refs)) event.preventDefault();
  };

  const adding = (result: { plan: FloorPlan; id: string } | null, kind: PieceRef["kind"]) => {
    if (!result) {
      setNote(t("floorLayoutFull"));
      return;
    }
    setNote(null);
    setDraft((current) => change(current, result.plan));
    setPicked([{ kind, id: result.id }]);
    setMenuOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      onSaved(await saveFloorPlan(cloud, { ...draft.plan, version: began.version }, { layout: true }));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setSaving(false);
    }
  };

  const leave = () => {
    void askLeave(dirty).then((yes) => {
      if (yes) onCancel();
    });
  };

  const roomName = (choice: (typeof rooms)[number]) => choice.area?.name ?? (rooms.length === 1 ? t("floorRoom") : t("floorNoArea"));
  const shown = live ? live.rect : chosenItem?.rect;
  const scale = roomPx / ROOM_WIDTH;
  // Lines, marks, labels and handles keep their size on the screen at every zoom.
  const inv = 1 / view.z;
  const allRects = live ? items.map(rectOf) : [];

  return (
    <div data-testid="floor-layout-editor">
      <div className="flex flex-col gap-2 pb-3">
        {rooms.length > 1 ? (
          <div role="tablist" aria-label={t("floorAreas")} className="flex justify-center">
            <div className="inline-flex max-w-full overflow-x-auto rounded-control bg-tint-2">
              {rooms.map((choice) => {
                const open = choice.key === room;
                return (
                  <button
                    key={choice.key}
                    type="button"
                    role="tab"
                    aria-selected={open}
                    data-testid="floor-layout-area-tab"
                    data-area={choice.key}
                    onClick={() => {
                      setRoomKey(choice.key);
                      setPicked([]);
                      setMenuOpen(false);
                      show(WHOLE_ROOM);
                    }}
                    className={`${trackTabClass(open)} shrink-0 px-5`}
                  >
                    {roomName(choice)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="neutral" onClick={() => adding(addTable(draft.plan, room), "table")} data-testid="floor-layout-add-table">
            <Plus aria-hidden className="size-4" />
            {t("floorLayoutAddTable")}
          </Button>
          <Button variant="neutral" onClick={() => adding(addPiece(draft.plan, room), "piece")} data-testid="floor-layout-add-piece">
            <Plus aria-hidden className="size-4" />
            {t("floorLayoutAddPiece")}
          </Button>
          <Button variant="neutral" disabled={draft.past.length === 0} onClick={stepBack} data-testid="floor-layout-undo">
            <Undo2 aria-hidden className="size-4" />
            {t("floorLayoutUndo")}
          </Button>
          <span className="ml-auto flex items-center gap-1" data-testid="floor-layout-zoom" data-zoom={zoomPercent(view.z)}>
            <button type="button" aria-label={t("floorLayoutZoomOut")} title={t("floorLayoutZoomOut")} disabled={view.z <= MIN_ZOOM} onClick={() => zoomTo(nextStop(viewRef.current.z, -1))} className={TOOL} data-testid="floor-layout-zoom-out">
              <ZoomOut aria-hidden className="size-4" />
            </button>
            <span aria-hidden className="w-12 text-center text-sm font-medium text-ink tabular-nums">
              {zoomPercent(view.z)}%
            </span>
            <button type="button" aria-label={t("floorLayoutZoomIn")} title={t("floorLayoutZoomIn")} disabled={view.z >= MAX_ZOOM} onClick={() => zoomTo(nextStop(viewRef.current.z, 1))} className={TOOL} data-testid="floor-layout-zoom-in">
              <ZoomIn aria-hidden className="size-4" />
            </button>
            <button type="button" aria-label={t("floorLayoutWholeRoom")} title={t("floorLayoutWholeRoom")} disabled={view.z <= MIN_ZOOM} onClick={() => zoomTo(MIN_ZOOM)} className={TOOL} data-testid="floor-layout-zoom-whole">
              <Maximize aria-hidden className="size-4" />
            </button>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={snap}
            onClick={() => {
              writeSnap(!snap);
              setSnap(!snap);
            }}
            className="inline-flex min-h-control cursor-pointer items-center gap-2 rounded-control px-2 text-sm font-medium text-ink"
            data-testid="floor-layout-snap"
          >
            <Magnet aria-hidden className={`size-4 ${snap ? "text-ink" : "text-ink-soft"}`} />
            {t("floorLayoutSnap")}
            <span aria-hidden className={`relative h-6 w-10 rounded-full transition-colors duration-200 ${snap ? "bg-ok" : "bg-tint-4"}`}>
              <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow-switch transition-[left] duration-250 ease-travel motion-reduce:transition-none ${snap ? "left-[1.125rem]" : "left-0.5"}`} />
            </span>
          </button>
        </div>
        {pickedItems.length > 1 ? (
          // Two or more picked: line them up, space them evenly, or delete them.
          <div role="toolbar" aria-label={t("floorLayoutGroup")} className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="floor-layout-group" data-count={pickedItems.length}>
            <span className="text-sm font-semibold text-ink" data-testid="floor-layout-picked">
              {t("floorLayoutPicked").replace("{n}", String(pickedItems.length))}
            </span>
            <span className="flex items-center gap-1">
              <span className="mr-1 type-hint text-ink-soft">{t("floorLayoutLineUp")}</span>
              {LINE_UPS.map(({ side, icon: Icon, label }) => (
                <button
                  key={side}
                  type="button"
                  aria-label={`${t("floorLayoutLineUp")}: ${t(label)}`}
                  title={t(label)}
                  onClick={() => apply((next) => lineUp(next, pickedRefs, side))}
                  className={TOOL}
                  data-testid="floor-layout-line-up"
                  data-side={side}
                >
                  <Icon aria-hidden className="size-4" />
                </button>
              ))}
            </span>
            <span className="flex items-center gap-1">
              <span className="mr-1 type-hint text-ink-soft">{t("floorLayoutSpace")}</span>
              {SPACES.map(({ axis, icon: Icon, label }) => (
                <button
                  key={axis}
                  type="button"
                  aria-label={`${t("floorLayoutSpace")}: ${t(label)}`}
                  title={t(label)}
                  disabled={pickedItems.length < 3}
                  onClick={() => apply((next) => spaceOut(next, pickedRefs, axis))}
                  className={TOOL}
                  data-testid="floor-layout-space"
                  data-axis={axis}
                >
                  <Icon aria-hidden className="size-4" />
                </button>
              ))}
            </span>
            <Button variant="danger" onClick={() => removeAll(pickedRefs)} data-testid="floor-layout-delete-group">
              <Trash2 aria-hidden className="size-4" />
              {t("floorLayoutDelete")}
            </Button>
          </div>
        ) : (
          <p className="type-hint text-ink-soft">{t(view.z > MIN_ZOOM ? "floorLayoutZoomHint" : "floorLayoutHint")}</p>
        )}
        <p className="sr-only" role="status" aria-live="polite" data-testid="floor-layout-said">
          {said}
        </p>
        {note ? (
          <p className="type-hint text-ink-soft" role="status" data-testid="floor-layout-note">
            {note}
          </p>
        ) : null}
      </div>

      {/* The whole room fits on the screen above Save, so a piece can be dragged anywhere in it. */}
      <div className="relative mx-auto w-full" style={{ maxWidth: `max(30rem, calc((100dvh - 19rem) * ${ROOM_WIDTH / ROOM_LENGTH}))` }}>
        <div
          ref={frameRef}
          className="relative aspect-[16/10] w-full touch-none overflow-hidden overscroll-none rounded-panel shadow-card select-none"
          data-testid="floor-layout-view"
          data-zoom={view.z}
          onPointerDownCapture={pressFirst}
          onPointerMoveCapture={moveFirst}
          onPointerUpCapture={liftFirst}
          onPointerCancelCapture={liftFirst}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={cancelPress}
        >
        <div
          ref={roomRef}
          role="group"
          aria-label={t("floorLayoutRoom").replace("{room}", roomName(rooms.find((choice) => choice.key === room) ?? rooms[0]))}
          className={`absolute inset-0 origin-top-left touch-none overflow-hidden bg-paper-raised select-none ${view.z > MIN_ZOOM ? "cursor-grab" : ""} ${glide ? "transition-transform duration-200 ease-travel motion-reduce:transition-none" : ""}`}
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
            backgroundImage: "linear-gradient(to right, var(--color-rule-faint) 1px, transparent 1px), linear-gradient(to bottom, var(--color-rule-faint) 1px, transparent 1px)",
            backgroundSize: `${(100 * 100) / ROOM_WIDTH}% ${(100 * 100) / ROOM_LENGTH}%`,
          }}
          data-testid="floor-layout-room"
          data-area={room}
          onPointerDown={beginBox}
        >
          {items.map((item) => {
            const rect = rectOf(item);
            const on = isPicked(item.ref);
            const table = item.ref.kind === "table";
            const label = table ? (item.name ?? "") : item.label || t("floorLayoutPiece");
            return (
              <button
                key={keyOf(item.ref)}
                type="button"
                aria-label={label}
                aria-pressed={on}
                style={percentOf(rect)}
                onPointerDown={(event) => begin(event, item, "move")}
                onClick={(event) => {
                  // A key (Enter or Space) chooses it; a tap is handled on release.
                  if (event.detail === 0) {
                    setPicked([item.ref]);
                    setMenuOpen(true);
                  }
                }}
                onKeyDown={(event) => keys(event, item)}
                className={`absolute flex min-h-0 min-w-0 cursor-grab touch-none items-center justify-center text-center active:cursor-grabbing ${
                  table
                    ? `${item.round ? "rounded-full" : "rounded-[clamp(0.375rem,0.8vw,0.625rem)]"} ${item.busy ? "bg-ink text-paper-raised" : "bg-tint-3 text-ink"} z-10`
                    : "z-0 rounded-[clamp(0.375rem,0.8vw,0.625rem)] border border-edge bg-paper-raised text-ink-soft"
                } ${on ? "z-20 ring-2 ring-ink ring-offset-2 ring-offset-paper-raised" : ""}`}
                data-testid="floor-layout-item"
                data-kind={item.ref.kind}
                data-id={item.ref.id}
                {...(table ? { "data-name": item.name ?? "" } : { "data-label": item.label ?? "" })}
                data-round={item.round ? "true" : "false"}
                data-picked={on ? "true" : "false"}
                data-x={rect.x}
                data-y={rect.y}
                data-width={rect.width}
                data-length={rect.length}
                {...(table ? { "data-seats": item.seats ?? "" } : {})}
              >
                <span className="flex max-w-full min-w-0 flex-col items-center gap-0.5">
                  <span className={`max-w-full truncate px-1 leading-none ${table ? "font-display text-[clamp(0.8rem,1.4vw,1.25rem)] tabular-nums" : "type-hint"}`}>{table ? item.name : item.label}</span>
                  {table && item.seats ? (
                    <span className="max-w-full truncate px-1 text-[clamp(0.6rem,0.9vw,0.75rem)] leading-none tabular-nums" data-testid="floor-layout-seats-shown">
                      {t("floorLayoutSeatsShort").replace("{n}", String(item.seats))}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}

          {/* The box being drawn on the floor to pick several. */}
          {box ? <span aria-hidden className="pointer-events-none absolute z-40 rounded-small border border-ink bg-tint-1" style={percentOf(box)} data-testid="floor-layout-box" /> : null}

          {/*
            What lines up while a piece is dragged (DAN-305): a hairline through everything on the
            line with a small mark on each point that lines up, equal gaps as a soft band with the
            gap's size, matching sizes with the size beside both. In ink: the accent is for the
            next step, and a guide is not one. They never take a press and go on release.
          */}
          {live?.guides.map((guide, index) => (
            <span
              key={`g${index}`}
              aria-hidden
              className="pointer-events-none absolute z-40 bg-ink"
              style={
                guide.axis === "x"
                  ? { left: across(guide.at), top: down(guide.from), height: down(guide.to - guide.from), width: 1, transform: `translateX(-50%) scaleX(${inv})` }
                  : { top: down(guide.at), left: across(guide.from), width: across(guide.to - guide.from), height: 1, transform: `translateY(-50%) scaleY(${inv})` }
              }
              data-testid="floor-layout-guide"
              data-axis={guide.axis}
              data-at={guide.at}
            />
          ))}
          {live?.guides.flatMap((guide, index) =>
            marksOn(guide, allRects).map((mark) => (
              <svg
                key={`m${index}:${mark}`}
                aria-hidden
                viewBox="0 0 8 8"
                className="pointer-events-none absolute z-40 size-2 text-ink"
                style={{ left: guide.axis === "x" ? across(guide.at) : across(mark), top: guide.axis === "x" ? down(mark) : down(guide.at), transform: `translate(-50%, -50%) scale(${inv})` }}
                data-testid="floor-layout-mark"
              >
                <path d="M1 1l6 6M7 1l-6 6" fill="none" stroke="currentColor" strokeWidth="1.25" />
              </svg>
            )),
          )}
          {live?.gaps.map((gap, index) => (
            <span
              key={`d${index}`}
              aria-hidden
              className="pointer-events-none absolute z-40 flex items-center justify-center bg-tint-4"
              style={
                gap.axis === "x"
                  ? { left: across(gap.from), top: down(gap.at), width: across(gap.to - gap.from), height: 24 * inv, transform: "translateY(-50%)" }
                  : { left: across(gap.at), top: down(gap.from), height: down(gap.to - gap.from), width: 24 * inv, transform: "translateX(-50%)" }
              }
              data-testid="floor-layout-gap"
              data-size={Math.round(gap.to - gap.from)}
            >
              <span className={PILL} style={{ transform: `scale(${inv})` }}>
                {Math.round(gap.to - gap.from)}
              </span>
            </span>
          ))}
          {live?.sizes.map((size, index) => {
            // The size beside the piece, outside it, so the hand on the piece does not hide it.
            const wide = size.side === "width";
            const below = size.rect.y + size.rect.length < ROOM_LENGTH - 40;
            const right = size.rect.x + size.rect.width < ROOM_WIDTH - 60;
            const off = 10 * inv;
            return (
              <span
                key={`s${index}`}
                aria-hidden
                className="pointer-events-none absolute z-40 flex items-center justify-center"
                style={
                  wide
                    ? { left: across(size.rect.x), width: across(size.rect.width), top: `calc(${down(below ? size.rect.y + size.rect.length : size.rect.y)} + ${below ? off : -off}px)`, height: 0 }
                    : { top: down(size.rect.y), height: down(size.rect.length), left: `calc(${across(right ? size.rect.x + size.rect.width : size.rect.x)} + ${right ? off : -off}px)`, width: 0 }
                }
                data-testid="floor-layout-size"
                data-side={size.side}
              >
                <span className="absolute bg-ink" style={wide ? { left: 0, right: 0, top: 0, height: 1, transform: `translateY(-50%) scaleY(${inv})` } : { top: 0, bottom: 0, left: 0, width: 1, transform: `translateX(-50%) scaleX(${inv})` }} />
                <span className={`relative ${PILL}`} style={{ transform: `scale(${inv})` }}>
                  {wide ? size.rect.width : size.rect.length}
                </span>
              </span>
            );
          })}

          {/* Handles on the chosen one: each side and corner, big enough for a finger. */}
          {chosenItem && shown
            ? HANDLES.map((handle) => {
                const frame = percentOf(shown);
                const left = handle.includes("w") ? frame.left : handle.includes("e") ? `calc(${frame.left} + ${frame.width})` : `calc(${frame.left} + ${frame.width} / 2)`;
                const top = handle.includes("n") ? frame.top : handle.includes("s") ? `calc(${frame.top} + ${frame.height})` : `calc(${frame.top} + ${frame.height} / 2)`;
                return (
                  <span
                    key={handle}
                    aria-hidden
                    onPointerDown={(event) => begin(event, chosenItem, handle)}
                    className="absolute z-30 flex size-6 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center"
                    style={{ left, top, cursor: CURSOR[handle], scale: inv }}
                    data-testid="floor-layout-handle"
                    data-handle={handle}
                  >
                    <span className="size-2.5 rounded-full border-2 border-ink bg-paper-raised" />
                  </span>
                );
              })
            : null}
        </div>
        </div>

        {chosenItem && menuOpen && !live ? (
          <ItemMenu
            key={keyOf(chosenItem.ref)}
            item={chosenItem}
            plan={draft.plan}
            anchor={{ left: chosenItem.rect.x * scale * view.z + view.x, top: chosenItem.rect.y * scale * view.z + view.y, width: chosenItem.rect.width * scale * view.z, height: chosenItem.rect.length * scale * view.z }}
            frame={{ width: roomPx, height: (roomPx * ROOM_LENGTH) / ROOM_WIDTH }}
            onChange={(next) => setDraft((current) => change(current, next))}
            onCopy={() => {
              const copied = copyOf(draft.plan, chosenItem.ref);
              if (!copied) {
                setNote(t("floorLayoutFull"));
                return;
              }
              setDraft((current) => change(current, copied.plan));
              setPicked([{ kind: chosenItem.ref.kind, id: copied.id }]);
            }}
            onDelete={() => {
              apply((next) => remove(next, chosenItem.ref));
              setPicked([]);
              setMenuOpen(false);
            }}
          />
        ) : null}
      </div>

      {error ? (
        <p className="mt-4 notice-bad" role="alert" data-testid="floor-layout-error">
          {error}
        </p>
      ) : null}
      {/* Save and Cancel, where the tables editor has them (DAN-152). */}
      <div
        ref={dock}
        className="fixed inset-x-0 bottom-0 z-20 flex gap-2 bg-bar px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-dock md:sticky md:inset-x-auto md:z-10 md:-mx-8 md:mt-6 md:px-8 md:pb-3"
      >
        <Button disabled={saving} onClick={() => void save()} data-testid="floor-layout-save">
          {saving ? t("floorLayoutSaving") : t("floorLayoutSave")}
        </Button>
        <Button variant="neutral" disabled={saving} onClick={leave} data-testid="floor-layout-cancel">
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The chosen table's or piece's menu, beside it: the table's name or the
 * piece's label (with a few to pick from), round or square, copy and delete.
 * A table with open orders keeps its name and stays (the cloud says so).
 */
function ItemMenu({
  item,
  plan,
  anchor,
  frame,
  onChange,
  onCopy,
  onDelete,
}: {
  item: Item;
  plan: FloorPlan;
  anchor: { left: number; top: number; width: number; height: number };
  frame: { width: number; height: number };
  onChange: (plan: FloorPlan) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const table = item.ref.kind === "table";
  const [text, setText] = useState((table ? item.name : item.label) ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [seats, setSeatsText] = useState(item.seats ? String(item.seats) : "");
  const menu = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 256, height: 220 });
  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    const next = { width: el.offsetWidth, height: el.offsetHeight };
    setSize((current) => (current.width === next.width && current.height === next.height ? current : next));
  }, [problem, item.round]);
  const at = placeBeside(anchor, size, { width: frame.width, height: Math.max(frame.height, size.height + 16) });

  const commit = () => {
    if (table) {
      if (text.trim() === (item.name ?? "")) {
        setProblem(null);
        return;
      }
      const next = rename(plan, item.ref.id, text);
      if (next === "same_table" || next === "bad_table") {
        setProblem(t(next === "same_table" ? "floorLayoutSameName" : "floorLayoutBadName"));
        return;
      }
      setProblem(null);
      onChange(next);
    } else if (text !== (item.label ?? "")) {
      onChange(setLabel(plan, item.ref.id, text));
    }
  };

  // A name or seats typed and not yet kept are kept when the menu goes (DAN-211, text 25): a touch on the floor or on the next
  // table closes it before the box has lost the focus, so no blur ever comes. A name that cannot be kept is left as it was.
  const keep = () => {
    let next = plan;
    if (table) {
      const typed = seats.trim() === "" ? null : Number(seats);
      const seated = setSeats(next, item.ref.id, typed);
      if ((seated.tables.find((entry) => entry.id === item.ref.id)?.seats ?? null) !== item.seats) next = seated;
      if (!item.busy && text.trim() !== (item.name ?? "")) {
        const named = rename(next, item.ref.id, text);
        if (typeof named !== "string") next = named;
      }
    } else if (text !== (item.label ?? "")) next = setLabel(next, item.ref.id, text);
    if (next !== plan) onChange(next);
  };
  const keepNow = useRef(keep);
  useEffect(() => {
    keepNow.current = keep;
  });
  useEffect(() => () => keepNow.current(), []);

  /** Seats for bookings (DAN-157): 1 to 30, empty when not set. */
  const commitSeats = () => {
    const next = seats.trim() === "" ? null : Number(seats);
    const updated = setSeats(plan, item.ref.id, next);
    const kept = updated.tables.find((entry) => entry.id === item.ref.id)?.seats ?? null;
    setSeatsText(kept ? String(kept) : "");
    if (kept !== item.seats) onChange(updated);
  };

  return (
    <div
      ref={menu}
      className="absolute z-50 w-64 rounded-panel bg-paper-raised p-4 shadow-float"
      style={{ left: at.left, top: at.top }}
      data-testid="floor-layout-menu"
      data-kind={item.ref.kind}
    >
      <label className="type-label text-ink-soft" htmlFor="floor-layout-text">
        {t(table ? "floorLayoutName" : "floorLayoutLabel")}
      </label>
      <input
        id="floor-layout-text"
        className="field mt-1 w-full"
        value={text}
        maxLength={table ? MAX_TABLE_CHARS + 4 : MAX_LABEL_CHARS}
        disabled={table && item.busy}
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? "floor-layout-text-error" : undefined}
        data-testid={table ? "floor-layout-name" : "floor-layout-label"}
      />
      {problem ? (
        <p id="floor-layout-text-error" className="mt-1 type-hint text-accent-ink" role="alert" data-testid="floor-layout-name-error">
          {problem}
        </p>
      ) : null}
      {table ? (
        <div className="mt-3">
          <div className="flex items-center gap-3">
            <label className="type-label text-ink-soft" htmlFor="floor-layout-seats">
              {t("floorLayoutSeats")}
            </label>
            <input
              id="floor-layout-seats"
              className="field w-24"
              value={seats}
              inputMode="numeric"
              maxLength={2}
              autoComplete="off"
              onChange={(event) => setSeatsText(event.target.value.replace(/\D/g, ""))}
              onBlur={commitSeats}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitSeats();
                }
              }}
              aria-describedby="floor-layout-seats-hint"
              data-testid="floor-layout-seats"
            />
          </div>
          <p id="floor-layout-seats-hint" className="mt-1 type-hint text-ink-soft">
            {t("floorLayoutSeatsHint")}
          </p>
        </div>
      ) : null}
      {!table ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {PICKS.map((pick) => {
            const word = t(pick);
            return (
              <button
                key={pick}
                type="button"
                aria-pressed={item.label === word}
                className={buttonClass(item.label === word ? "ink" : "neutral", "sm")}
                onClick={() => {
                  setText(word);
                  onChange(setLabel(plan, item.ref.id, word));
                }}
                data-testid="floor-layout-label-pick"
                data-label={word}
              >
                {word}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mt-3 flex rounded-control bg-tint-2">
          {([false, true] as const).map((round) => (
            <button
              key={String(round)}
              type="button"
              aria-pressed={item.round === round}
              className={`${trackTabClass(item.round === round)} flex-1 px-2`}
              onClick={() => onChange(setRound(plan, item.ref.id, round))}
              data-testid={round ? "floor-layout-round" : "floor-layout-square"}
            >
              {t(round ? "floorLayoutRound" : "floorLayoutSquare")}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <Button variant="neutral" className="flex-1" onClick={onCopy} data-testid="floor-layout-copy">
          <Copy aria-hidden className="size-4" />
          {t("floorLayoutCopy")}
        </Button>
        {item.busy ? null : (
          <Button variant="danger" className="flex-1" onClick={onDelete} data-testid="floor-layout-delete">
            <Trash2 aria-hidden className="size-4" />
            {t("floorLayoutDelete")}
          </Button>
        )}
      </div>
      {item.busy ? (
        <p className="mt-2 type-hint text-ink-soft" data-testid="floor-layout-busy">
          {t("floorLayoutBusy")}
        </p>
      ) : null}
    </div>
  );
}
