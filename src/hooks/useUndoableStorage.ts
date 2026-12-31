import { useCallback, useEffect, useState } from 'react';

interface UndoState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function loadFromStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveToStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Undo/Redo state hook with automatic LocalStorage persistence (max 60 snapshots).
 */
export function useUndoableStorage<T>(storageKey: string, initialValue: T, maxHistory = 60) {
  const [state, setState] = useState<UndoState<T>>(() => ({
    past: [],
    present: loadFromStorage<T>(storageKey, initialValue),
    future: [],
  }));

  useEffect(() => {
    saveToStorage(storageKey, state.present);
  }, [storageKey, state.present]);

  const set = useCallback(
    (updater: T | ((prev: T) => T)) => {
      setState((prev) => {
        const nextPresent =
          typeof updater === 'function' ? (updater as (p: T) => T)(prev.present) : updater;
        if (nextPresent === prev.present) return prev;
        const nextPast =
          prev.past.length >= maxHistory
            ? [...prev.past.slice(prev.past.length - maxHistory + 1), prev.present]
            : [...prev.past, prev.present];
        return {
          past: nextPast,
          present: nextPresent,
          future: [],
        };
      });
    },
    [maxHistory]
  );

  const undo = useCallback(() => {
    setState((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future.slice(0, maxHistory - 1)],
      };
    });
  }, [maxHistory]);

  const redo = useCallback(() => {
    setState((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: prev.future.slice(1),
      };
    });
  }, []);

  return {
    value: state.present,
    set,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
