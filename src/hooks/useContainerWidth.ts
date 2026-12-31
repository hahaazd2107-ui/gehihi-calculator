import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { LayoutMode } from '../types/calculator';

export const COMPACT_BREAKPOINT_DP = 550;
export const EXPANDED_BREAKPOINT_DP = 850;

export function resolveLayoutMode(widthDp: number): LayoutMode {
  if (widthDp < COMPACT_BREAKPOINT_DP) return 'compact';
  if (widthDp < EXPANDED_BREAKPOINT_DP) return 'medium';
  return 'expanded';
}

export function useContainerWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => {
      setWidth(el.getBoundingClientRect().width);
    };

    update();
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, [ref]);

  return {
    width,
    layoutMode: resolveLayoutMode(width),
  };
}
