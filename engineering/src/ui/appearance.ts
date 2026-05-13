// UI appearance state — dark/light theme. The DOM (`<html data-theme>`)
// is the canonical record; this module is a thin React binding around it
// plus a localStorage mirror for cross-reload persistence.
//
// First-paint bootstrap lives in `engineering/index.html` (inline script
// before the module bundle). Keep `STORAGE_KEY` here in sync with the
// literal in that script.
//
// State is a module-level subscriber set + `useSyncExternalStore`; no
// React Context, no Provider in App.tsx. Multiple `useAppearance()`
// callers stay in sync because all reads pull from the DOM, all writes
// go through `setTheme`, and `setTheme` notifies every subscriber.

import { useSyncExternalStore } from "react";

export type ThemeMode = "dark" | "light";

export const STORAGE_KEY = "maquett:appearance:theme";

const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getTheme(): ThemeMode {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function setTheme(mode: ThemeMode): void {
  if (getTheme() === mode) return;
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // private/incognito modes may throw; theme just won't persist
  }
  notify();
}

// Cross-tab sync: when another tab writes the storage key, mirror the
// change into this tab's DOM and notify subscribers. The `storage` event
// only fires on tabs *other than* the one that called setItem, so we
// don't loop.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    if (e.newValue !== "light" && e.newValue !== "dark") return;
    if (getTheme() === e.newValue) return;
    document.documentElement.dataset.theme = e.newValue;
    notify();
  });
}

export function useAppearance(): [ThemeMode, (mode: ThemeMode) => void] {
  const mode = useSyncExternalStore(subscribe, getTheme, getTheme);
  return [mode, setTheme];
}
