"use client";
import { useEffect } from "react";

type Nav = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
/** The number on the app's home-screen icon (iPhone, iPad and installed desktop apps; Android has no such number).
 *  n = what's waiting for this person, the same as the red numbers in the menu. 0 clears it. Never in the way. */
export function AppBadge({ n }: { n: number }) {
  useEffect(() => {
    try {
      const nav = navigator as Nav;
      if (n > 0) nav.setAppBadge?.(n)?.catch(() => {}); else nav.clearAppBadge?.()?.catch(() => {});
    } catch { /* not supported here */ }
  }, [n]);
  return null;
}
