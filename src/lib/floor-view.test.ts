import { describe, expect, it } from "vitest";
import { MAX_ZOOM, WHOLE_ROOM, clampView, nextStop, panBy, pinchFactor, pinched, roomPoint, wheelPixels, zoomAt, zoomPercent } from "./floor-view";

const size = { width: 800, height: 500 };

describe("moving about the room in the layout editor (DAN-305)", () => {
  it("starts with the whole room", () => {
    expect(WHOLE_ROOM).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("keeps the point under the pointer where it is when zooming in", () => {
    const point: [number, number] = [600, 125];
    const before = roomPoint(WHOLE_ROOM, point);
    const closer = zoomAt(WHOLE_ROOM, point, 2, size);
    expect(closer.z).toBe(2);
    expect(roomPoint(closer, point)).toEqual(before);
    const closest = zoomAt(closer, [10, 490], 3.5, size);
    const [x, y] = roomPoint(closest, [10, 490]);
    const [wasX, wasY] = roomPoint(closer, [10, 490]);
    expect(x).toBeCloseTo(wasX, 6);
    expect(y).toBeCloseTo(wasY, 6);
  });

  it("never zooms out past the whole room or in past four times", () => {
    expect(zoomAt(WHOLE_ROOM, [400, 250], 0.2, size)).toEqual(WHOLE_ROOM);
    expect(zoomAt(WHOLE_ROOM, [0, 0], 50, size).z).toBe(MAX_ZOOM);
  });

  it("never shows anything beyond the room's walls", () => {
    expect(clampView({ x: 300, y: -9000, z: 2 }, size)).toEqual({ x: 0, y: -500, z: 2 });
    expect(panBy({ x: -100, y: -100, z: 2 }, 500, 0, size)).toEqual({ x: 0, y: -100, z: 2 });
    expect(panBy(WHOLE_ROOM, -40, 25, size)).toEqual(WHOLE_ROOM);
    // Zooming out from a corner slides the room back inside.
    const corner = clampView({ x: -1600, y: -1000, z: 3 }, size);
    expect(zoomAt(corner, [400, 250], 1, size)).toEqual(WHOLE_ROOM);
  });

  it("reads a wheel in pixels, lines and pages", () => {
    expect(wheelPixels({ deltaX: 3, deltaY: -7, deltaMode: 0 }, 500)).toEqual({ dx: 3, dy: -7 });
    expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 500)).toEqual({ dx: 0, dy: 48 });
    expect(wheelPixels({ deltaX: 0, deltaY: -1, deltaMode: 2 }, 500)).toEqual({ dx: 0, dy: -500 });
  });

  it("turns a pinch or a wheel notch into a gentle step, however hard the wheel is spun", () => {
    expect(pinchFactor(0)).toBe(1);
    expect(pinchFactor(-10)).toBeCloseTo(Math.exp(0.1), 9);
    expect(pinchFactor(-400)).toBeCloseTo(Math.exp(0.3), 9);
    expect(pinchFactor(400)).toBeCloseTo(Math.exp(-0.3), 9);
  });

  it("steps through fixed sizes with the buttons and the keys", () => {
    expect(nextStop(1, 1)).toBe(1.5);
    expect(nextStop(1.7, 1)).toBe(2);
    expect(nextStop(1.7, -1)).toBe(1.5);
    expect(nextStop(4, 1)).toBe(4);
    expect(nextStop(1, -1)).toBe(1);
  });

  it("keeps the room point between two fingers under them as they spread and move", () => {
    const from = { mid: [400, 250] as [number, number], apart: 100 };
    const to = { mid: [430, 240] as [number, number], apart: 200 };
    const before = roomPoint(WHOLE_ROOM, from.mid);
    const after = pinched(WHOLE_ROOM, from, to, size);
    expect(after.z).toBe(2);
    expect(roomPoint(after, to.mid)).toEqual(before);
  });

  it("says the zoom in whole percent", () => {
    expect(zoomPercent(1)).toBe(100);
    expect(zoomPercent(1.4142)).toBe(141);
  });
});
