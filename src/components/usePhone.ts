"use client";

import { useSyncExternalStore } from "react";

/** globals.css의 md와 같은 경계 */
const QUERY = "(width < 43.75rem)";
const watch = (f: () => void) => {
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", f);
  return () => query.removeEventListener("change", f);
};

/** 폰 폭인지. 모양만 다르면 CSS(max-md:)로 하고, 그리는 것 자체가 다를 때만 쓴다 */
export const usePhone = () =>
  useSyncExternalStore(
    watch,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
