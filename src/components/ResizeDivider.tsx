import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

interface ResizeDividerProps {
  onResize: (clientX: number) => void;
  onDragStateChange: (dragging: boolean) => void;
}

export function ResizeDivider({ onResize, onDragStateChange }: ResizeDividerProps) {
  const draggingRef = useRef(false);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = true;
    onDragStateChange(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    onResize(e.clientX);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    onDragStateChange(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      id="split-resize-divider"
      className="resize-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label="Kéo để chỉnh tỷ lệ giữa Máy tính và Bảng vẽ"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <span className="resize-handle-pill" aria-hidden="true" />
    </div>
  );
}
