/** What an order is short of (DAN-261), by number: the item on the order, the dish that is short (the same, or one in it when it is a set), and how many are left. */
export type Short = { item: number; short: number; left: number };

export class DanError extends Error {
  readonly code: string;
  readonly short?: Short;

  constructor(code: string, message: string, short?: Short) {
    super(message);
    this.name = "DanError";
    this.code = code;
    this.short = short;
  }
}

export function isDanError(error: unknown): error is DanError {
  return error instanceof DanError;
}

/** A request to the Dan cloud that failed before it answered: it could not be reached, or took too long. */
export function asDanError(error: unknown): DanError {
  if (isDanError(error)) return error;
  if (error instanceof Error && error.name === "AbortError") {
    return new DanError("timeout", "The Dan cloud took too long to answer.");
  }
  return new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection.");
}
