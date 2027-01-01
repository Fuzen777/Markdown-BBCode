// ==> Section 1 - Text Color Window <==
// Lazily loaded by color-picker.js. Fuzen-Kit's picker, with the app's swatches and the buttons in its footer.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, ColorPickerPopover, Input } from '@fuzen/ui/react';
import { normalizeHex, normalizeSavedColors } from './colors.js';
import { renderColorSwatches } from './color-swatches.js';
import { holdApp } from './open-dialogs.js';
import { ReactWindow } from './react/react-window.tsx';

type ColorMode = 'hex' | 'rgb' | 'hsl';
interface SavedColor { hex: string; name?: string }

export interface ColorWindowOptions {
  color: string;
  mode: ColorMode;
  savedColors: SavedColor[];
  onModeChange: (mode: ColorMode) => void;
  onSaveColor?: ((color: string, name: string) => Promise<{ status?: string; colors?: SavedColor[] } | undefined>) | null;
  onRemoveSavedColor?: ((color: string) => Promise<SavedColor[] | undefined>) | null;
}

const PANEL_CLASS = 'color-window';
const FULL_MESSAGE = 'Maximum 12 saved colors. Remove one to save a new color.';
const findPanel = () => document.querySelector<HTMLElement>(`.${PANEL_CLASS}`);

function Swatches({ savedColors, color, onSelect, onRemoveSaved }: {
  savedColors: SavedColor[];
  color: string;
  onSelect: (color: string, name: string) => void;
  onRemoveSaved: ((color: string) => void) | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  // The same swatches as the toolbar and the selection bar, which aren't React.
  useLayoutEffect(() => {
    renderColorSwatches(container.current!, {
      savedColors,
      activeColor: color,
      onSelect: (hex: string, meta?: { saved?: boolean; name?: string }) => onSelect(hex, meta?.saved ? meta.name ?? '' : ''),
      onRemoveSaved,
    } as never);
  });
  return <div id="color-dialog-swatches" className="color-dialog-swatches" ref={container} />;
}

function ColorWindow({ anchor, options, onDone }: { anchor: HTMLElement; options: ColorWindowOptions; onDone: (color: string | null) => void }) {
  const [color, setColor] = useState(options.color);
  const [savedColors, setSavedColors] = useState(options.savedColors);
  const [swatchName, setSwatchName] = useState('');
  const [error, setError] = useState('');
  const mode = useRef<ColorMode>(options.mode);
  // What was typed as a hex color, valid or not: the picker puts the last valid one back once the field loses focus.
  const typedHex = useRef<string | null>(null);

  const pick = (hex: string) => {
    setColor(hex);
    setError('');
    typedHex.current = null;
  };

  // The picker reports neither its format nor what is being typed.
  const { onModeChange } = options;
  useEffect(() => {
    const panel = findPanel();
    if (!panel) return undefined;
    const onInput = (event: Event) => {
      const field = event.target as HTMLInputElement;
      if (field.closest('.fui-cp-field--hex')) typedHex.current = field.value;
    };
    const onClick = (event: MouseEvent) => {
      const next = (event.target as Element).closest('.fui-cp-seg-btn')?.textContent?.trim().toLowerCase() as ColorMode | undefined;
      if (!next || next === mode.current) return;
      mode.current = next;
      typedHex.current = null;
      setError('');
      onModeChange(next);
    };
    // Captured, so that it comes before the picker handles the same event.
    panel.addEventListener('input', onInput, true);
    panel.addEventListener('click', onClick, true);
    // The picker can't take the focus before it has been placed, one frame later.
    const focusFrame = requestAnimationFrame(() => panel.querySelector<HTMLInputElement>('.fui-cp-field:not([hidden]) input, .fui-cp-channels:not([hidden]) input')?.focus());
    return () => {
      cancelAnimationFrame(focusFrame);
      panel.removeEventListener('input', onInput, true);
      panel.removeEventListener('click', onClick, true);
    };
  }, [onModeChange]);

  /** The color to use, or null after saying what is wrong with it. */
  const validColor = () => {
    if (mode.current === 'hex') {
      try { return normalizeHex(typedHex.current ?? color) as string; }
      catch (problem) { setError((problem as Error).message); return null; }
    }
    if (findPanel()?.querySelector('.fui-cp-field[data-invalid="true"]')) {
      setError(mode.current === 'rgb' ? 'RGB values must be whole numbers between 0 and 255.' : 'HSL values are out of range.');
      return null;
    }
    return color;
  };

  const apply = () => {
    const valid = validColor();
    if (valid) onDone(valid);
  };

  const saveSwatch = async () => {
    const valid = validColor();
    if (!valid || !options.onSaveColor) return;
    const result = await options.onSaveColor(valid, swatchName);
    if (result?.status === 'full') { setError(FULL_MESSAGE); return; }
    pick(valid);
    if (Array.isArray(result?.colors)) setSavedColors(normalizeSavedColors(result.colors));
  };

  const removeSaved = async (hex: string) => {
    const next = await options.onRemoveSavedColor!(hex);
    setSavedColors(current => (Array.isArray(next) ? normalizeSavedColors(next) : current.filter(entry => entry.hex !== hex)));
    setError(current => (current === FULL_MESSAGE ? '' : current));
  };

  return (
    <>
      <div className="fui-backdrop" />
      <ColorPickerPopover
        anchor={anchor}
        value={color}
        defaultFormat={options.mode}
        className={PANEL_CLASS}
        manageTooltips={false}
        labels={{ dialog: 'Text Color' }}
        onPreview={pick}
        onCommit={pick}
        onClose={() => onDone(null)}
        footer={(
          <div className="color-window-footer">
            <Swatches
              savedColors={savedColors}
              color={color}
              onSelect={(hex, name) => { pick(hex); setSwatchName(name); }}
              onRemoveSaved={options.onRemoveSavedColor ? hex => void removeSaved(hex) : null}
            />
            <div className="color-save-row">
              <Input
                size="sm"
                maxLength={40}
                placeholder="Optional Name"
                aria-label="Swatch Name"
                autoComplete="off"
                value={swatchName}
                onChange={event => setSwatchName(event.target.value)}
              />
              <Button size="sm" variant="secondary" onClick={() => void saveSwatch()}>Save Swatch</Button>
            </div>
            <p id="color-error" role="alert">{error}</p>
            <div className="color-window-actions">
              <output id="color-preview-value">{color}</output>
              <Button variant="boxless" onClick={() => onDone(null)}>Cancel</Button>
              <Button variant="primary" onClick={apply}>Apply Color</Button>
            </div>
          </div>
        )}
      />
    </>
  );
}

// ==> Section 2 - Opening <==
let colorWindow: ReactWindow | null = null;
let closeFailed: (() => void) | null = null;
let openedCount = 0;

/** Resolves to the applied color, or null when cancelled. */
export function openColorWindow(host: HTMLElement, options: ColorWindowOptions, onError: (error: unknown) => void) {
  colorWindow ??= new ReactWindow(host, error => { closeFailed?.(); onError(error); });
  const view = colorWindow;
  return new Promise<string | null>(resolve => {
    const close = (color: string | null) => { holdApp('color', false); resolve(color); };
    closeFailed = () => close(null);
    holdApp('color', true);
    openedCount += 1;
    view.render(<ColorWindow key={openedCount} anchor={host} options={options} onDone={color => { view.render(null); close(color); }} />);
  });
}
