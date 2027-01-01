// ==> Section 1 - Style Presets Page <==
// Rename, re-flavor or delete presets. Styles come from blocks (Style Presets… in a block menu).
import { useEffect, useState, type CSSProperties } from 'react';
import { InlineConfirmButton, Input, SegmentedControl } from '@fuzen/ui/react';
import { AppIcon } from '../react/app-icon.tsx';
import { STYLE_PRESET_FLAVORS, blockTypeLabel, normalizePresetName, styleSummary } from '../style-presets.js';
import { SectionTitle } from './settings-rows.tsx';
import type { SettingsHost, StylePreset, StylePresetStore } from './settings-host.ts';

function sampleStyle({ bold, italic, underline, color, font }: StylePreset['style']): CSSProperties {
  return {
    fontWeight: bold ? 600 : undefined,
    fontStyle: italic ? 'italic' : undefined,
    textDecoration: underline ? 'underline' : undefined,
    color: color || undefined,
    fontFamily: font || undefined,
  };
}

function PresetRow({ preset, onChange, onDelete }: { preset: StylePreset; onChange: (preset: StylePreset) => void; onDelete: () => void }) {
  const [name, setName] = useState(preset.name);
  const rename = () => {
    const next = normalizePresetName(name, preset.name) as string;
    setName(next);
    if (next !== preset.name) onChange({ ...preset, name: next });
  };
  return (
    <div className="settings-row settings-preset-row" data-preset={preset.id}>
      <div className="settings-row-label">
        <div className="settings-preset-title">
          <span className={`settings-preset-sample${preset.style.quoted ? ' quoted' : ''}${preset.style.centered ? ' centered' : ''}`} style={sampleStyle(preset.style)}>
            {blockTypeLabel(preset.blockType)}
          </span>
          <Input
            size="sm"
            className="settings-preset-name"
            aria-label={`${preset.name} Preset Name`}
            spellCheck={false}
            value={name}
            onChange={event => setName(event.target.value)}
            onBlur={rename}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
          />
        </div>
        <span className="settings-hint">{styleSummary(preset.style)}</span>
      </div>
      <div className="settings-row-control">
        <SegmentedControl
          ariaLabel={`${preset.name} Files`}
          size="sm"
          options={(STYLE_PRESET_FLAVORS as [string, string][]).map(([value, label]) => ({ value, label }))}
          value={preset.flavor}
          onChange={flavor => onChange({ ...preset, flavor })}
        />
        <InlineConfirmButton size="sm" aria-label={`Delete ${preset.name}`} tooltip={`Delete ${preset.name}`} label={<AppIcon name="delete" />} onConfirm={onDelete} />
      </div>
    </div>
  );
}

export function PresetsPage({ host }: { host: SettingsHost }) {
  const [store, setStore] = useState<StylePresetStore | null>(null);
  useEffect(() => {
    let shown = true;
    void host.loadStylePresets().then(loaded => { if (shown) setStore(loaded); });
    return () => { shown = false; };
  }, [host]);
  const save = async (presets: StylePreset[]) => {
    const next = { ...store!, presets };
    setStore(next);
    await host.saveStylePresets(next);
  };
  return (
    <>
      <SectionTitle title="Style Presets" />
      <p className="settings-hint">Apply them from a block menu or the command palette (F1). Nexus and Steam presets only show in files of that format.</p>
      {store?.presets.map(preset => (
        <PresetRow
          key={preset.id}
          preset={preset}
          onChange={changed => void save(store.presets.map(entry => (entry.id === changed.id ? changed : entry)))}
          onDelete={() => void save(store.presets.filter(entry => entry.id !== preset.id))}
        />
      ))}
      {store && !store.presets.length && (
        <div className="settings-empty">
          <span className="settings-label">No Style Presets</span>
          <span className="settings-hint">Style a heading or paragraph, then choose Style Presets… in its block menu to save it.</span>
        </div>
      )}
    </>
  );
}
