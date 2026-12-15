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
  Plus,
  Trash2,
  Undo2,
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
import { resized, snapDistance, snapMove, snapResize, type Handle, type Snapped } from "@/lib/floor-snap";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { useDock } from "@/lib/use-dock";
import { Button } from "./ui";

/**
 * The layout editor (RK, 14 Dec 2026, DAN-155): the owner lays out each room
 * of the floor plan. Tables and the room's other pieces (a bar, a wall, a
 * door) are rectangles: drag one to move it, pull an edge or a corner to
 * size it, tap it for its name or label, round or square, copy and delete.
 * Pieces snap to each other and to the room while Snap is on (kept on this
 * device); Alt skips it for one drag. Arrow keys nudge the chosen one
 * (Shift for further), Delete takes it off, Undo steps back. Nothing is saved
 * until Save layout. Tablets and computers only: a phone's screen is too small to
 * place things well.
 *
 * Several at once (RK, 15 Dec 2026, DAN-156): a box dragged on bare floor
 * picks everything it touches, Shift (or Ctrl or Cmd) and a click adds or
 * takes one away, Ctrl or Cmd and A picks the whole room. A picked group
 * moves as one block and snaps by its outline; a bar lines it up, spaces it
 * evenly or deletes it (tables with open orders stay).
 */

const SNAP_KEY = "dan.floorSnap";
/** A press that moves less than this is a tap. */
const TAP_PIXELS = 3;
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSOR: Record<Handle, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" };
const PICKS: CopyKey[] = ["floorLayoutBar", "floorLayoutKitchen", "floorLayoutWall", "floorLayoutDoor"];
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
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
const TOOL = "inline-flex size-control cursor-pointer items-center justify-center rounded-small border border-rule text-ink hover:bg-tint-1 disabled:cursor-not-allowed disabled:opacity-40";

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
type Press =
  | { what: "item"; ref: PieceRef; mode: "move" | Handle; group: { ref: PieceRef; rect: Rect }[]; toggle: boolean; x: number; y: number; id: number; scale: number; moved: boolean }
  | { what: "box"; from: { x: number; y: number }; left: number; top: number; add: boolean; x: number; y: number; id: number; scale: number; moved: boolean };

/** A drag before it lands: where each moving one is, how far the group went, and what it lines up with. */
type Live = Snapped & { rects: Record<string, Rect>; step: { dx: number; dy: number } };

/** Room units as a share of the room's width or length, for drawing. */
const across = (units: number) => `${(units / ROOM_WIDTH) * 100}%`;
const down = (units: number) => `${(units / ROOM_LENGTH) * 100}%`;

const sameRef = (a: PieceRef | null, b: PieceRef | null) => Boolean(a && b && a.kind === b.kind && a.id === b.id);
const keyOf = (ref: PieceRef) => `${ref.kind}:${ref.id}`;
const plain = (rect: Rect): Snapped => ({ rect, guides: [], gaps: [], sizes: [] });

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
  const roomRef = useRef<HTMLDivElement | null>(null);
  const press = useRef<Press | null>(null);
  const liveRef = useRef<Live | null>(null);
  const dirty = changed(draft, plan);
  const busyIds = useMemo(() => new Set(now.filter((entry) => entry.busy && entry.tableId).map((entry) => entry.tableId!)), [now]);

  // The room's width on the screen, for the snap distance and the menu.
  useLayoutEffect(() => {
    const el = roomRef.current;
    if (!el) return;
    const measure = () => setRoomPx(el.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
    [apply, removeAll],
  );

  // Leaving with changes asks first: the browser's own question on reload or close, ours on a link.
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    const link = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (target && !window.confirm(t("floorLayoutLeave"))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", link, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", link, true);
    };
  }, [dirty, t]);

  // Keys anywhere on the page, unless a field has them: Ctrl or Cmd and Z steps back, with A picks the
  // whole room; the arrows, Delete and Escape act on what is picked, so a box pick needs no focus.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.closest("input, textarea");
      if (field || event.defaultPrevented) return;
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
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [stepBack, items, pickedRefs, keyOn]);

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
    press.current = { what: "item", ref: item.ref, mode, group, toggle, x: event.clientX, y: event.clientY, id: event.pointerId, scale: ROOM_WIDTH / width, moved: false };
  };

  // A press on bare floor starts a box; a tap there lets go of what is picked.
  const beginBox = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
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

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    const dxPx = event.clientX - current.x;
    const dyPx = event.clientY - current.y;
    if (!current.moved && Math.hypot(dxPx, dyPx) < TAP_PIXELS) return;
    if (current.what === "box") {
      current.moved = true;
      setBox(boxOf(current.from, pointAt(current, event)));
      return;
    }
    if (current.toggle) return;
    current.moved = true;
    const dx = dxPx * current.scale;
    const dy = dyPx * current.scale;
    const moving = new Set(current.group.map((entry) => keyOf(entry.ref)));
    const others = items.filter((item) => !moving.has(keyOf(item.ref))).map((item) => item.rect);
    const snapping = snap && !event.altKey;
    const distance = snapDistance(ROOM_WIDTH / current.scale);
    let next: Live;
    if (current.mode === "move") {
      // One piece or a group: its outline moves, snaps, and stays in the room as a whole.
      const rects = current.group.map((entry) => entry.rect);
      const bounds = boundsOf(rects);
      const rough = shifted(rects, dx, dy);
      const target = { ...bounds, x: bounds.x + rough.dx, y: bounds.y + rough.dy };
      const snapped = snapping ? snapMove(target, others, distance) : plain(target);
      const step = shifted(rects, snapped.rect.x - bounds.x, snapped.rect.y - bounds.y);
      next = {
        ...snapped,
        rect: { ...bounds, x: bounds.x + step.dx, y: bounds.y + step.dy },
        step,
        rects: Object.fromEntries(current.group.map(({ ref, rect }) => [keyOf(ref), { ...rect, x: rect.x + step.dx, y: rect.y + step.dy }])),
      };
    } else {
      const start = current.group[0].rect;
      const sized = snapping ? snapResize(start, current.mode, dx, dy, others, distance) : plain(resized(start, current.mode, dx, dy));
      next = { ...sized, step: { dx: 0, dy: 0 }, rects: { [keyOf(current.ref)]: sized.rect } };
    }
    liveRef.current = next;
    setLive(next);
  };

  const end = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    press.current = null;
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

  // A focused table or piece takes the keys for its group, or for itself when it is not picked.
  const keys = (event: React.KeyboardEvent<HTMLElement>, item: Item) => {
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
      onSaved(await saveFloorPlan(cloud, draft.plan, { layout: true }));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setSaving(false);
    }
  };

  const leave = () => {
    if (dirty && !window.confirm(t("floorLayoutLeave"))) return;
    onCancel();
  };

  const roomName = (choice: (typeof rooms)[number]) => choice.area?.name ?? (rooms.length === 1 ? t("floorRoom") : t("floorNoArea"));
  const shown = live ? live.rect : chosenItem?.rect;
  const scale = roomPx / ROOM_WIDTH;

  return (
    <div data-testid="floor-layout-editor">
      <div className="flex flex-col gap-2 pb-3">
        {rooms.length > 1 ? (
          <div role="tablist" aria-label={t("floorAreas")} className="flex justify-center">
            <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-control bg-tint-2 p-1">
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
                    }}
                    className={`min-h-control shrink-0 cursor-pointer rounded-control px-3.5 text-sm font-semibold tracking-wide ${open ? "bg-accent text-on-accent" : "text-ink-soft hover:text-ink"}`}
                  >
                    {roomName(choice)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="line" onClick={() => adding(addTable(draft.plan, room), "table")} data-testid="floor-layout-add-table">
            <Plus aria-hidden className="size-4" />
            {t("floorLayoutAddTable")}
          </Button>
          <Button variant="line" onClick={() => adding(addPiece(draft.plan, room), "piece")} data-testid="floor-layout-add-piece">
            <Plus aria-hidden className="size-4" />
            {t("floorLayoutAddPiece")}
          </Button>
          <Button variant="ghost" disabled={draft.past.length === 0} onClick={stepBack} data-testid="floor-layout-undo">
            <Undo2 aria-hidden className="size-4" />
            {t("floorLayoutUndo")}
          </Button>
          <button
            type="button"
            role="switch"
            aria-checked={snap}
            onClick={() => {
              writeSnap(!snap);
              setSnap(!snap);
            }}
            className="ml-auto inline-flex min-h-control cursor-pointer items-center gap-2 rounded-control px-2 text-sm font-medium text-ink"
            data-testid="floor-layout-snap"
          >
            <Magnet aria-hidden className={`size-4 ${snap ? "text-accent" : "text-ink-soft"}`} />
            {t("floorLayoutSnap")}
            <span aria-hidden className={`relative h-6 w-10 rounded-full transition-colors ${snap ? "bg-accent" : "bg-tint-2"}`}>
              <span className={`absolute top-0.5 size-5 rounded-full bg-paper-raised shadow-knob transition-[left] ${snap ? "left-[1.125rem]" : "left-0.5"}`} />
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
            <Button variant="ghost" onClick={() => removeAll(pickedRefs)} data-testid="floor-layout-delete-group">
              <Trash2 aria-hidden className="size-4" />
              {t("floorLayoutDelete")}
            </Button>
          </div>
        ) : (
          <p className="type-hint text-ink-soft">{t("floorLayoutHint")}</p>
        )}
        {note ? (
          <p className="type-hint text-ink-soft" role="status" data-testid="floor-layout-note">
            {note}
          </p>
        ) : null}
      </div>

      {/* The whole room fits on the screen above Save, so a piece can be dragged anywhere in it. */}
      <div className="relative mx-auto w-full" style={{ maxWidth: `max(30rem, calc((100dvh - 19rem) * ${ROOM_WIDTH / ROOM_LENGTH}))` }}>
        <div
          ref={roomRef}
          role="group"
          aria-label={t("floorLayoutRoom").replace("{room}", roomName(rooms.find((choice) => choice.key === room) ?? rooms[0]))}
          className="relative aspect-[16/10] w-full touch-none overflow-hidden rounded-panel border border-rule bg-paper select-none"
          style={{
            backgroundImage: "linear-gradient(to right, var(--color-rule-faint) 1px, transparent 1px), linear-gradient(to bottom, var(--color-rule-faint) 1px, transparent 1px)",
            backgroundSize: `${(100 * 100) / ROOM_WIDTH}% ${(100 * 100) / ROOM_LENGTH}%`,
          }}
          data-testid="floor-layout-room"
          data-area={room}
          onPointerDown={beginBox}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={cancelPress}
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
                className={`absolute flex min-h-0 min-w-0 cursor-grab touch-none items-center justify-center border text-center active:cursor-grabbing ${
                  table
                    ? `${item.round ? "rounded-full" : "rounded-md"} ${item.busy ? "border-accent bg-accent-soft text-accent-ink" : "border-rule bg-paper-raised text-ink shadow-knob"} z-10`
                    : "z-0 rounded-md border-rule bg-tint-2 text-ink-soft"
                } ${on ? "z-20 ring-2 ring-accent" : ""}`}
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
                    <span className="max-w-full truncate px-1 text-[clamp(0.6rem,0.9vw,0.75rem)] leading-none text-ink-soft tabular-nums" data-testid="floor-layout-seats-shown">
                      {t("floorLayoutSeatsShort").replace("{n}", String(item.seats))}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}

          {/* The box being drawn on the floor to pick several. */}
          {box ? <span aria-hidden className="pointer-events-none absolute z-40 rounded-small border border-accent bg-accent/10" style={percentOf(box)} data-testid="floor-layout-box" /> : null}

          {/* What lines up while a piece is dragged: guides, equal gaps, matching sizes. */}
          {live?.guides.map((guide, index) => (
            <span
              key={`g${index}`}
              aria-hidden
              className={`pointer-events-none absolute z-40 border-accent ${guide.axis === "x" ? "border-l" : "border-t"}`}
              style={guide.axis === "x" ? { left: across(guide.at), top: down(guide.from), height: down(guide.to - guide.from) } : { top: down(guide.at), left: across(guide.from), width: across(guide.to - guide.from) }}
              data-testid="floor-layout-guide"
              data-axis={guide.axis}
              data-at={guide.at}
            />
          ))}
          {live?.gaps.map((gap, index) => (
            <span
              key={`d${index}`}
              aria-hidden
              className={`pointer-events-none absolute z-40 border-dashed border-accent ${gap.axis === "x" ? "border-t-2" : "border-l-2"}`}
              style={gap.axis === "x" ? { left: across(gap.from), top: down(gap.at), width: across(gap.to - gap.from) } : { left: across(gap.at), top: down(gap.from), height: down(gap.to - gap.from) }}
              data-testid="floor-layout-gap"
            />
          ))}
          {live?.sizes.map((size, index) => (
            <span key={`s${index}`} aria-hidden className="pointer-events-none absolute z-30 rounded-md ring-2 ring-accent/50" style={percentOf(size.rect)} data-testid="floor-layout-size" data-side={size.side} />
          ))}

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
                    style={{ left, top, cursor: CURSOR[handle] }}
                    data-testid="floor-layout-handle"
                    data-handle={handle}
                  >
                    <span className="size-2.5 rounded-full border-2 border-accent bg-paper-raised" />
                  </span>
                );
              })
            : null}
        </div>

        {chosenItem && menuOpen && !live ? (
          <ItemMenu
            key={keyOf(chosenItem.ref)}
            item={chosenItem}
            plan={draft.plan}
            anchor={{ left: chosenItem.rect.x * scale, top: chosenItem.rect.y * scale, width: chosenItem.rect.width * scale, height: chosenItem.rect.length * scale }}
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
        <p className="mt-4 notice" role="alert" data-testid="floor-layout-error">
          {error}
        </p>
      ) : null}
      {/* Save and Cancel, where the tables editor has them (DAN-152). */}
      <div
        ref={dock}
        className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-rule bg-bar px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:z-10 md:-mx-8 md:mt-6 md:px-8 md:pb-3"
      >
        <Button disabled={saving} onClick={() => void save()} data-testid="floor-layout-save">
          {saving ? t("floorLayoutSaving") : t("floorLayoutSave")}
        </Button>
        <Button variant="ghost" disabled={saving} onClick={leave} data-testid="floor-layout-cancel">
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
      className="absolute z-50 w-64 rounded-panel border border-rule bg-paper-raised p-3 shadow-float"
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
          <label className="type-label text-ink-soft" htmlFor="floor-layout-seats">
            {t("floorLayoutSeats")}
          </label>
          <input
            id="floor-layout-seats"
            className="field mt-1 w-24"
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
          <p id="floor-layout-seats-hint" className="mt-1 type-hint text-ink-soft">
            {t("floorLayoutSeatsHint")}
          </p>
        </div>
      ) : null}
      {!table ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {PICKS.map((pick) => {
            const word = t(pick);
            return (
              <button
                key={pick}
                type="button"
                className={`min-h-8 cursor-pointer rounded-small border px-2 text-sm ${item.label === word ? "border-accent bg-accent-soft text-accent-ink" : "border-rule text-ink hover:bg-tint-1"}`}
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
        <div className="mt-3 flex gap-1 rounded-control bg-tint-2 p-1">
          {([false, true] as const).map((round) => (
            <button
              key={String(round)}
              type="button"
              aria-pressed={item.round === round}
              className={`min-h-control flex-1 cursor-pointer rounded-small px-2 text-sm font-medium ${item.round === round ? "bg-paper-raised text-ink shadow-knob" : "text-ink-soft hover:text-ink"}`}
              onClick={() => onChange(setRound(plan, item.ref.id, round))}
              data-testid={round ? "floor-layout-round" : "floor-layout-square"}
            >
              {t(round ? "floorLayoutRound" : "floorLayoutSquare")}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <Button variant="line" className="flex-1" onClick={onCopy} data-testid="floor-layout-copy">
          <Copy aria-hidden className="size-4" />
          {t("floorLayoutCopy")}
        </Button>
        {item.busy ? null : (
          <Button variant="ghost" className="flex-1" onClick={onDelete} data-testid="floor-layout-delete">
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
