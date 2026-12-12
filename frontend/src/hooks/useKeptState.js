import { useState, useCallback } from "react";

const store = new Map(); // lives as long as the browser tab is open, resets on refresh

export default function useKeptState(key, initial = null) {
  const [value, setValue] = useState(() =>
    store.has(key) ? store.get(key) : typeof initial === "function" ? initial() : initial
  );

  const set = useCallback(
    (v) => {
      setValue((prev) => {
        const next = typeof v === "function" ? v(prev) : v;
        store.set(key, next);
        return next;
      });
    },
    [key]
  );

  return [value, set];
}