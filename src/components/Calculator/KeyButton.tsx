import type { KeyDef } from '../../types/calculator';

interface KeyButtonProps {
  keyDef: KeyDef;
  shiftActive: boolean;
  alphaActive: boolean;
  onPress: (keyDef: KeyDef) => void;
}

function renderKeyFace(keyDef: KeyDef) {
  switch (keyDef.displayType) {
    case 'fraction':
      return (
        <span className="key-math-frac" aria-hidden="true">
          <span className="box-sq" />
          <span className="frac-bar" />
          <span className="box-sq hollow" />
        </span>
      );
    case 'sqrt':
      return (
        <span className="key-math-inline" aria-hidden="true">
          <span className="sym">√</span>
          <span className="box-sq overbar" />
        </span>
      );
    case 'x2':
      return (
        <span className="key-math-inline" aria-hidden="true">
          <i>x</i>
          <sup>2</sup>
        </span>
      );
    case 'xpow':
      return (
        <span className="key-math-inline" aria-hidden="true">
          <i>x</i>
          <sup className="box-sup" />
        </span>
      );
    case 'logbase':
      return (
        <span className="key-math-inline" aria-hidden="true">
          log<sub className="box-sub" />(<span className="box-sq" />)
        </span>
      );
    case 'integral':
      return (
        <span className="key-math-inline" aria-hidden="true">
          <span className="sym">∫</span>
          <span className="box-sq" />
        </span>
      );
    case 'inv':
      return (
        <span className="key-math-inline" aria-hidden="true">
          <i>x</i>
          <sup>−1</sup>
        </span>
      );
    case 'dms':
      return (
        <span className="key-math-inline dms-face" aria-hidden="true">
          ° ′ ″
        </span>
      );
    case 'sd':
      return (
        <span className="key-math-inline" aria-hidden="true">
          S<span className="sd-arrow">⇔</span>D
        </span>
      );
    case 'tenpow':
      return (
        <span className="key-math-inline" aria-hidden="true">
          ×10<sup><i>x</i></sup>
        </span>
      );
    case 'shift-lbl':
      return <span className="key-legend-face shift-text">SHIFT</span>;
    case 'alpha-lbl':
      return <span className="key-legend-face alpha-text">ALPHA</span>;
    default:
      return <span className="key-text-face">{keyDef.label}</span>;
  }
}

export function KeyButton({ keyDef, shiftActive, alphaActive, onPress }: KeyButtonProps) {
  const isModifierActive =
    (keyDef.action === 'shift' && shiftActive) ||
    (keyDef.action === 'alpha' && alphaActive);

  const isTopRound = keyDef.variant === 'metallic-round';
  const showOuterLegend = !isTopRound && (keyDef.shift || keyDef.alpha);

  return (
    <div className={`key-cell key-cell--${keyDef.variant}`}>
      {showOuterLegend && (
        <div className="key-sublabels" aria-hidden="true">
          <span className="sublabel-shift">{keyDef.shift?.text ?? ''}</span>
          <span
            className={`sublabel-alpha ${
              keyDef.alpha?.tone === 'base'
                ? 'sublabel-base'
                : keyDef.alpha?.tone === 'cmplx'
                  ? 'sublabel-cmplx'
                  : ''
            }`}
          >
            {keyDef.alpha?.text ?? ''}
          </span>
        </div>
      )}
      {isTopRound && keyDef.shift && (
        <div className="key-sublabels key-sublabels--center" aria-hidden="true">
          <span className="sublabel-shift">{keyDef.shift.text}</span>
        </div>
      )}
      <button
        type="button"
        id={`calc-key-${keyDef.id}`}
        className={`calc-key calc-key--${keyDef.variant}${isModifierActive ? ' is-active' : ''}`}
        aria-label={keyDef.ariaLabel}
        aria-pressed={keyDef.action === 'shift' || keyDef.action === 'alpha' ? isModifierActive : undefined}
        onClick={() => onPress(keyDef)}
      >
        {renderKeyFace(keyDef)}
      </button>
    </div>
  );
}
