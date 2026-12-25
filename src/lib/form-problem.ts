"use client";

import { useCallback, useEffect, useState } from "react";

/** What is wrong with a form: with one of its fields (`field` is its id), or with the whole of it (null). */
export type Problem = { field: string | null; text: string };

export type FormProblem = {
  /** Says what is wrong. With a field's id the words stand at that field, and the field takes the focus. */
  say: (text: string, field?: string | null) => void;
  clear: () => void;
  /** The words for one field, if it is the one that is wrong. */
  at: (field: string) => string | undefined;
  /** The words for the whole form, where no field is to blame. */
  rest: string | null;
};

/**
 * One problem at a time, beside the field it is about (DAN-302). The words
 * were under the whole form before, so on a long one the owner had to work
 * out which field was meant, and a screen reader was not told at all.
 */
export function useFormProblem(): FormProblem {
  const [problem, setProblem] = useState<Problem | null>(null);
  // After the render: the field may be on a page of the form that is only now on show. Typed in, it is no longer wrong until it is checked again.
  useEffect(() => {
    const field = problem?.field ? document.getElementById(problem.field) : null;
    if (!field) return;
    field.focus();
    // Heard on the window, after React has kept what was typed. On the field itself it came first, and the page
    // was drawn again with the old words in the field: the first letter typed after a problem was lost.
    const typed = (event: Event) => {
      if (event.target === field) setProblem(null);
    };
    window.addEventListener("input", typed);
    return () => {
      window.removeEventListener("input", typed);
    };
  }, [problem]);
  const say = useCallback((text: string, field: string | null = null) => setProblem({ field, text }), []);
  const clear = useCallback(() => setProblem(null), []);
  return { say, clear, at: (field) => (problem?.field === field ? problem.text : undefined), rest: problem && !problem.field ? problem.text : null };
}
