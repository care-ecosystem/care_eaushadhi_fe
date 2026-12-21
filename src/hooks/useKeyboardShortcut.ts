import { useEffect, useRef } from "react";

const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable=''], [contenteditable='true']";

// Same overlays care_fe's shortcut handler treats as blocking.
const OPEN_OVERLAY_SELECTOR = [
  "[role='dialog'][data-open]",
  "[role='alertdialog'][data-open]",
  "[role='menu'][data-open]",
  "[role='listbox']",
].join(", ");

interface KeyboardShortcutOptions {
  /** The shortcut is only registered while this is true. */
  enabled?: boolean;
}

/**
 * Runs `handler` when `key` is pressed without modifiers, for as long as the
 * calling component is mounted and `enabled` is true. Ignored while typing in
 * a field or while a dialog, menu or listbox is open.
 *
 * Plugin-local counterpart of care_fe's shortcut hooks: those depend on
 * care_fe's ShortcutContext, which is not shared with plugins, and care_fe
 * only binds some keys (such as `m`) in contexts plugin routes do not set.
 */
export function useKeyboardShortcut(
  key: string,
  handler: () => void,
  { enabled = true }: KeyboardShortcutOptions = {},
) {
  // Always call the latest handler without re-registering the listener.
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const shortcutKey = key.toLowerCase();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      if (e.key.toLowerCase() !== shortcutKey) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

      const target = e.target instanceof Element ? e.target : null;
      if (
        target?.closest(EDITABLE_SELECTOR) ||
        document.querySelector(OPEN_OVERLAY_SELECTOR)
      ) {
        return;
      }

      e.preventDefault();
      handlerRef.current();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [key, enabled]);
}
