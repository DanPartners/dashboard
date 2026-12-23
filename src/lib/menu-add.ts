/**
 * The Menu page, opened with a way to add items already up (DAN-220): the
 * setup's items step goes to one of these. The page takes the word off its
 * address once that is closed, so a reload after it is just the menu.
 */
export const ADD_PARAM = "add";
export const ADD_BY_IMPORT = `/shop/menu?${ADD_PARAM}=import`;
export const ADD_BY_HAND = `/shop/menu?${ADD_PARAM}=type`;

export type MenuAdd = "import" | "type";

export function menuAddAsked(value: string | null | undefined): MenuAdd | null {
  return value === "import" || value === "type" ? value : null;
}
