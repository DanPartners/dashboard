"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";

/** The old Till address: it leads to New order, which has no keypad now (DAN-91). */
export function TillRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace(CREATE_ORDER_ROUTE);
  }, [router]);
  return null;
}
