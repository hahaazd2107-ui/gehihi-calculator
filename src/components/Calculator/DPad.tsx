export type DPadDirection = 'up' | 'down' | 'left' | 'right';

interface DPadProps {
  onDirection: (dir: DPadDirection) => void;
}

export function DPad({ onDirection }: DPadProps) {
  return (
    <div className="dpad-shell" role="group" aria-label="Phím điều hướng 4 chiều">
      <div className="dpad-disc">
        <button
          type="button"
          id="calc-dpad-up"
          className="dpad-btn dpad-btn--up"
          aria-label="Lên"
          onClick={() => onDirection('up')}
        >
          <span aria-hidden="true">▲</span>
        </button>
        <button
          type="button"
          id="calc-dpad-left"
          className="dpad-btn dpad-btn--left"
          aria-label="Trái"
          onClick={() => onDirection('left')}
        >
          <span aria-hidden="true">◀</span>
        </button>
        <div className="dpad-center" aria-hidden="true" />
        <button
          type="button"
          id="calc-dpad-right"
          className="dpad-btn dpad-btn--right"
          aria-label="Phải"
          onClick={() => onDirection('right')}
        >
          <span aria-hidden="true">▶</span>
        </button>
        <button
          type="button"
          id="calc-dpad-down"
          className="dpad-btn dpad-btn--down"
          aria-label="Xuống"
          onClick={() => onDirection('down')}
        >
          <span aria-hidden="true">▼</span>
        </button>
      </div>
    </div>
  );
}
