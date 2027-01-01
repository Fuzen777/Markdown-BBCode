// ==> Section 1 - Settings Rows <==
import type { ReactNode } from 'react';
import { SegmentedControl, ToggleSwitch } from '@fuzen/ui/react';
import { NumberField } from '../react/number-field.tsx';

export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-label">
        <span className="settings-label">{label}</span>
        {hint && <span className="settings-hint">{hint}</span>}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}

export function ChoiceRow<T extends string>({ label, hint, choices, value, onChange }: {
  label: string;
  hint?: string;
  choices: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <SettingRow label={label} hint={hint}>
      <SegmentedControl ariaLabel={label} options={choices.map(([choice, text]) => ({ value: choice, label: text }))} value={value} onChange={onChange} />
    </SettingRow>
  );
}

/** The whole row switches it, not only the switch. */
export function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <ToggleSwitch className="settings-row" label={label} description={hint} checked={checked} onChange={onChange} />;
}

export function NumberRow({ label, hint, unit, value, range, step, onChange }: {
  label: string;
  hint?: string;
  unit: string;
  value: number;
  range: { min: number; max: number };
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <SettingRow label={label} hint={hint}>
      <NumberField ariaLabel={label} unit={unit} value={value} min={range.min} max={range.max} step={step} enableMultipliers onChange={onChange} />
    </SettingRow>
  );
}

export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="settings-section-header"><h3>{title}</h3>{children}</div>;
}
