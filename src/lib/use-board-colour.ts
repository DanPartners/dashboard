"use client";

import { shownColour } from "./board";
import { DEFAULT_THEME, resolveTheme, specOf } from "./theme";

/** The dashboard's paper: always Dan's look (DAN-92). */
const PAPER = resolveTheme(specOf(DEFAULT_THEME)).page.paper;

/** A column colour as it shows on the dashboard's paper (strengthened if it would be hard to see). */
export function useBoardColour(): (colour: string) => string {
  return (colour: string) => shownColour(colour, PAPER).colour;
}

/** The dashboard's background, for saying which colours were strengthened. */
export function useBoardPaper(): string {
  return PAPER;
}
