"use client";

import { Copy, Magnet, Plus, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { roomChoices, saveFloorPlan, type FloorPlan, type TableNow } from "@/lib/floor";
import { addPiece, addTable, change, changed, copyOf, nudge, remove, rename, setLabel, setRect, setRound, startDraft, undo, type Arrow, type Draft, type PieceRef } from "@/lib/floor-draft";
import { placeBeside } from "@/lib/floor-layout";
import { MAX_LABEL_CHARS, MAX_TABLE_CHARS, ROOM_LENGTH, ROOM_WIDTH, percentOf, piecesIn, roomRects, tablesIn, type Rect } from "@/lib/floor-room";
import { clampMove, resized, snapDistance, snapMove, snapResize, type Handle, type Snapped } from "@/lib/floor-snap";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { useDock } from "@/lib/use-dock";
import { Button } from "./ui";

/**
 * The layout editor (RK, 14 Dec 2026, DAN-155): the owner lays out each room
 * of the floor plan. Tables and the room's other pieces (a bar, a wall, a
 * door) are rectangles: drag one to move it, pull an edge or a corner to
 * size it, tap it for its name or label, round or square, copy and delete.
 * Pieces snap to each other and to the room while Snap is on (kept on this
 * device); Alt skips it for one drag. Arrow keys nudge the chosen one (Shift
 * for further), Delete takes it off, Undo steps back. Nothing is saved until
 * Save layout. Tablets and computers only: a phone's screen is too small to
 * place things well.
 */

const SNAP_KEY = "dan.floorSnap";
/** A press that moves less than this is a tap. */
const TAP_PIXELS = 3;
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSOR: Record<Handle, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" };
const PICKS: CopyKey[] = ["floorLayoutBar", "floorLayoutKitchen", "floorLayoutWall", "floorLayoutDoor"];
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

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
type Item = { ref: PieceRef; rect: Rect; round: boolean; name: string | null; label: string | null; busy: boolean };

/** A press on a table, a piece or a handle, until the finger or mouse lets go. */
type Press = { ref: PieceRef; mode: "move" | Handle; start: Rect; x: number; y: number; id: number; scale: number; moved: boolean };

type Live = Snapped & { ref: PieceRef };

/** Room units as a share of the room's width or length, for drawing. */
const across = (units: number) => `${(units / ROOM_WIDTH) * 100}%`;
const down = (units: number) => `${(units / ROOM_LENGTH) * 100}%`;

const sameRef = (a: PieceRef | null, b: PieceRef | null) => Boolean(a && b && a.kind === b.kind && a.id === b.id);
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
  const [chosen, setChosen] = useState<PieceRef | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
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
      ...pieces.map((piece) => ({ ref: { kind: "piece" as const, id: piece.id }, rect: { x: piece.x, y: piece.y, width: piece.width, length: piece.length }, round: false, name: null, label: piece.label, busy: false })),
      ...tables.map((table, index) => ({ ref: { kind: "table" as const, id: table.id }, rect: rects[index], round: rects[index].round, name: table.name, label: null, busy: busyIds.has(table.id) })),
    ];
  }, [draft.plan, room, busyIds]);
  const chosenItem = items.find((item) => sameRef(item.ref, chosen)) ?? null;
  const rectOf = (item: Item) => (live && sameRef(live.ref, item.ref) ? live.rect : item.rect);

  const apply = useCallback((next: (plan: FloorPlan) => FloorPlan) => setDraft((current) => change(current, next(current.plan))), []);
  // A step back closes the menu, so it never shows what was undone.
  const stepBack = useCallback(() => {
    setDraft(undo);
    setMenuOpen(false);
  }, []);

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

  // Ctrl or Cmd and Z steps back, unless a field has the keys.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.closest("input, textarea");
      if (!field && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        stepBack();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [stepBack]);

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
    press.current = { ref: item.ref, mode, start: item.rect, x: event.clientX, y: event.clientY, id: event.pointerId, scale: ROOM_WIDTH / width, moved: false };
  };

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    const dxPx = event.clientX - current.x;
    const dyPx = event.clientY - current.y;
    if (!current.moved && Math.hypot(dxPx, dyPx) < TAP_PIXELS) return;
    current.moved = true;
    const dx = dxPx * current.scale;
    const dy = dyPx * current.scale;
    const others = items.filter((item) => !sameRef(item.ref, current.ref)).map((item) => item.rect);
    const snapping = snap && !event.altKey;
    const distance = snapDistance(ROOM_WIDTH / current.scale);
    let next: Snapped;
    if (current.mode === "move") {
      const moved = clampMove({ ...current.start, x: current.start.x + dx, y: current.start.y + dy });
      next = snapping ? snapMove(moved, others, distance) : plain(moved);
    } else {
      next = snapping ? snapResize(current.start, current.mode, dx, dy, others, distance) : plain(resized(current.start, current.mode, dx, dy));
    }
    liveRef.current = { ...next, ref: current.ref };
    setLive(liveRef.current);
  };

  const end = (event: React.PointerEvent<HTMLElement>) => {
    const current = press.current;
    if (!current || current.id !== event.pointerId) return;
    press.current = null;
    const landed = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (current.moved && landed) {
      apply((next) => setRect(next, current.ref, landed.rect));
      setChosen(current.ref);
      setMenuOpen(false);
    } else if (current.mode === "move") {
      setMenuOpen((open) => (sameRef(chosen, current.ref) ? !open : true));
      setChosen(current.ref);
    }
  };

  const cancelPress = () => {
    press.current = null;
    liveRef.current = null;
    setLive(null);
  };

  const keys = (event: React.KeyboardEvent<HTMLElement>, item: Item) => {
    if (ARROWS.includes(event.key)) {
      event.preventDefault();
      apply((next) => setRect(next, item.ref, nudge(item.rect, event.key as Arrow, event.shiftKey)));
      setChosen(item.ref);
    } else if ((event.key === "Delete" || event.key === "Backspace") && !item.busy) {
      event.preventDefault();
      apply((next) => remove(next, item.ref));
      setChosen(null);
    } else if (event.key === "Escape") {
      setChosen(null);
      setMenuOpen(false);
    }
  };

  const adding = (result: { plan: FloorPlan; id: string } | null, kind: PieceRef["kind"]) => {
    if (!result) {
      setNote(t("floorLayoutFull"));
      return;
    }
    setNote(null);
    setDraft((current) => change(current, result.plan));
    setChosen({ kind, id: result.id });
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
                      setChosen(null);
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
        <p className="type-hint text-ink-soft">{t("floorLayoutHint")}</p>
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
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setChosen(null);
              setMenuOpen(false);
            }
          }}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={cancelPress}
        >
          {items.map((item) => {
            const rect = rectOf(item);
            const picked = sameRef(item.ref, chosen);
            const table = item.ref.kind === "table";
            const label = table ? (item.name ?? "") : item.label || t("floorLayoutPiece");
            return (
              <button
                key={`${item.ref.kind}:${item.ref.id}`}
                type="button"
                aria-label={label}
                aria-pressed={picked}
                style={percentOf(rect)}
                onPointerDown={(event) => begin(event, item, "move")}
                onClick={(event) => {
                  // A key (Enter or Space) chooses it; a tap is handled on release.
                  if (event.detail === 0) {
                    setChosen(item.ref);
                    setMenuOpen(true);
                  }
                }}
                onKeyDown={(event) => keys(event, item)}
                className={`absolute flex min-h-0 min-w-0 cursor-grab touch-none items-center justify-center border text-center active:cursor-grabbing ${
                  table
                    ? `${item.round ? "rounded-full" : "rounded-md"} ${item.busy ? "border-accent bg-accent-soft text-accent-ink" : "border-rule bg-paper-raised text-ink shadow-knob"} z-10`
                    : "z-0 rounded-md border-rule bg-tint-2 text-ink-soft"
                } ${picked ? "z-20 ring-2 ring-accent" : ""}`}
                data-testid="floor-layout-item"
                data-kind={item.ref.kind}
                data-id={item.ref.id}
                {...(table ? { "data-name": item.name ?? "" } : { "data-label": item.label ?? "" })}
                data-round={item.round ? "true" : "false"}
                data-x={rect.x}
                data-y={rect.y}
                data-width={rect.width}
                data-length={rect.length}
              >
                <span className={`max-w-full truncate px-1 leading-none ${table ? "font-display text-[clamp(0.8rem,1.4vw,1.25rem)] tabular-nums" : "type-hint"}`}>{table ? item.name : item.label}</span>
              </button>
            );
          })}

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
                const box = percentOf(shown);
                const left = handle.includes("w") ? box.left : handle.includes("e") ? `calc(${box.left} + ${box.width})` : `calc(${box.left} + ${box.width} / 2)`;
                const top = handle.includes("n") ? box.top : handle.includes("s") ? `calc(${box.top} + ${box.height})` : `calc(${box.top} + ${box.height} / 2)`;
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
            key={`${chosenItem.ref.kind}:${chosenItem.ref.id}`}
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
              setChosen({ kind: chosenItem.ref.kind, id: copied.id });
            }}
            onDelete={() => {
              apply((next) => remove(next, chosenItem.ref));
              setChosen(null);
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
