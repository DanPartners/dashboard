import type { Metadata } from "next";
import { Suspense } from "react";
import { MenuBoard } from "@/components/menu-board";

export const metadata: Metadata = { title: "Menu" };

/** The setup opens it with a way to add items up (`?add=import`), read in the browser. */
export default function MenuPage() {
  return (
    <Suspense fallback={null}>
      <MenuBoard />
    </Suspense>
  );
}
