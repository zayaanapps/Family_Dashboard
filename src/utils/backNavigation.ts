import {useEffect, useRef} from 'react';

export type BackHandler = () => boolean;

interface BackEntry {
  id: number;
  handler: BackHandler;
}

const stack: BackEntry[] = [];
let nextId = 1;

/**
 * Registers a LIFO back-navigation handler.
 * The most recently registered active handler runs first when device/browser back is pressed.
 * Returning `true` consumes the back event; returning `false` passes it down the stack.
 */
export function registerBackHandler(handler: BackHandler): () => void {
  const entry: BackEntry = {id: nextId++, handler};
  stack.push(entry);
  return () => {
    const idx = stack.findIndex((item) => item.id === entry.id);
    if (idx !== -1) {
      stack.splice(idx, 1);
    }
  };
}

/**
 * Dispatches a back event from the top (most recently opened) handler downward.
 * Returns `true` if any layer consumed the event.
 */
export function dispatchBackNavigation(): boolean {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    try {
      if (stack[i].handler()) {
        return true;
      }
    } catch {
      // Continue down stack if a handler throws.
    }
  }
  return false;
}

/**
 * Hook that registers a back handler while `enabled` is true.
 * Uses a ref so changing handler closures never reorders the LIFO stack.
 */
export function useBackHandler(enabled: boolean, handler: BackHandler): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    return registerBackHandler(() => handlerRef.current());
  }, [enabled]);
}

interface AndroidAppControlBridge {
  minimizeApp?: () => void;
  exitApp?: () => void;
}

function getAndroidControl(): AndroidAppControlBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & {AndroidAppControl?: AndroidAppControlBridge}).AndroidAppControl;
}

/** Sends the native Android app smoothly to the background without destroying its state. */
export function minimizeNativeApp(): boolean {
  const control = getAndroidControl();
  if (control?.minimizeApp) {
    control.minimizeApp();
    return true;
  }
  return false;
}

/** Cleanly closes the native Android app activity. */
export function exitNativeApp(): boolean {
  const control = getAndroidControl();
  if (control?.exitApp) {
    control.exitApp();
    return true;
  }
  return false;
}
