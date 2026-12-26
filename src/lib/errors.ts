/** What an order is short of (DAN-261), by number: the item on the order, the dish that is short (the same, or one in it when it is a set), and how many are left. */
export type Short = { item: number; short: number; left: number };

export class DanError extends Error {
  readonly code: string;
  readonly short?: Short;
  /** What else the cloud said beside the code: the line of an import that is wrong, say (DAN-211, text 40). */
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, short?: Short, details?: Record<string, unknown>) {
    super(message);
    this.name = "DanError";
    this.code = code;
    this.short = short;
    this.details = details;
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
