import type { Metadata } from "next";
import { FloorPlanView } from "@/components/floor-plan";

export const metadata: Metadata = { title: "Floor plan" };

/** The floor plan (DAN-81): the tables live, the collection orders beside them, and a live bar. */
export default function FloorPage() {
  return <FloorPlanView />;
}
