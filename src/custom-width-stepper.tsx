// ==> Section 1 - Custom Width In The View Menu <==
import { createRoot, type Root } from 'react-dom/client';
import { CUSTOM_WIDTH_RANGE } from './documents.js';
import { NumberField } from './react/number-field.tsx';

let root: Root | null = null;

/** Draws the field in the View menu, or gives it its new value. */
export function showCustomWidth(host: HTMLElement, value: number, onChange: (value: number) => void) {
  root ??= createRoot(host);
  root.render(
    <NumberField ariaLabel="Custom Width" size="sm" unit="px" value={value} {...CUSTOM_WIDTH_RANGE} step={10} enableMultipliers onChange={onChange} />,
  );
}
