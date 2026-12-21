/**
 * Reading size (RK, 21 Dec 2026, DAN-184): how large the dashboard's words
 * are, picked by whoever reads this screen and kept on the device. Four
 * steps; the second is the size the dashboard was drawn at. Every size in the
 * dashboard is in rem, so one number on the page's root moves them together.
 */
export type ReadingSize = 0 | 1 | 2 | 3;

export const READING_STANDARD: ReadingSize = 1;

/** The root's font size at each step, in percent of the browser's own. */
const SCALES: readonly number[] = [93.75, 100, 112.5, 125];

export function readingScale(size: ReadingSize): number {
  return SCALES[size];
}

/** One step smaller or larger, stopping at each end. */
export function stepReadingSize(size: ReadingSize, by: -1 | 1): ReadingSize {
  return normalizeReadingSize(Math.min(SCALES.length - 1, Math.max(0, size + by)));
}

/** What the device kept, read as a step: anything else is the standard size. */
export function normalizeReadingSize(value: unknown): ReadingSize {
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : READING_STANDARD;
}

/** Larger than the dashboard was drawn at: where room is short, something gives way to the words. */
export function isLargeReading(size: ReadingSize): boolean {
  return size > READING_STANDARD;
}
