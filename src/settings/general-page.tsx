// ==> Section 1 - General Page <==
import { useEffect, useMemo, useState } from 'react';
import { FileAssociationsPicker, Select } from '@fuzen/ui/react';
import { CODE_BLOCK_MAX_LINES_RANGE } from '../code-block-meta.js';
import { CUSTOM_WIDTH_RANGE, FILE_ASSOCIATION_IDS } from '../documents.js';
import { LINK_DEPTH_RANGE, LINK_UP_RANGE } from '../file-link-index.js';
import { NumberField } from '../react/number-field.tsx';
import { ChoiceRow, NumberRow, SectionTitle, SettingRow, SwitchRow } from './settings-rows.tsx';
import type { SettingsHost, SettingsState } from './settings-host.ts';

const MARKDOWN_EXTENSIONS = ['.md', '.markdown', '.mdbbcode'];
const ASSOCIATION_PRESETS = [
  { id: 'markdown', label: 'Markdown', ids: MARKDOWN_EXTENSIONS, tooltip: 'Select .md, .markdown, and .mdbbcode' },
  { id: 'all', label: 'All', ids: ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt'], tooltip: 'Select all supported extensions' },
  { id: 'none', label: 'None', ids: [], tooltip: 'Unregister all file associations' },
];
/** Shown until Windows has been asked. */
const UNKNOWN_ASSOCIATIONS: NonNullable<SettingsState['fileAssociationsStatus']> = {
  registered: false,
  ownedByThisCopy: false,
  defaultAppsUri: 'ms-settings:defaultapps',
  effectiveIds: [],
  entries: FILE_ASSOCIATION_IDS.map(id => ({ id, kind: 'fileExtension', target: id, label: id, ownerKind: 'unclaimed', canDirectClaim: true })),
};

function FontSelect({ label, fallback, family, families, onChange }: { label: string; fallback: string; family: string; families: string[]; onChange: (family: string) => void }) {
  const options = useMemo(() => {
    // A font that is no longer installed still shows as the current choice.
    const known = !family || families.includes(family) ? families : [family, ...families];
    return [{ value: '', label: fallback }, ...known.map(name => ({ value: name, label: name }))];
  }, [fallback, families, family]);
  return <Select ariaLabel={label} className="settings-font" searchable searchPlaceholder="Find a Font" emptyMessage="No installed font matches." options={options} value={family} onChange={onChange} />;
}

export function GeneralPage({ state, host }: { state: SettingsState; host: SettingsHost }) {
  const [families, setFamilies] = useState<string[]>([]);
  const { isDev } = state;
  useEffect(() => {
    let shown = true;
    void host.listEditorFonts().catch(() => []).then(loaded => { if (shown) setFamilies(loaded); });
    if (!isDev) host.refreshFileAssociationsStatus();
    return () => { shown = false; };
  }, [host, isDev]);

  return (
    <>
      <SectionTitle title="General" />
      <ChoiceRow label="Theme" hint="Auto follows Windows." choices={[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]} value={state.theme} onChange={host.setTheme} />
      <ChoiceRow label="BBCode Dialect" hint="Used for the preview, Copy BBCode and Export." choices={[['nexus', 'Nexus'], ['steam', 'Steam']]} value={state.bbcodeTarget} onChange={host.setBBCodeTarget} />
      <SwitchRow label="Auto-Sync .mdbbcode To .txt" hint="Automatically create and update a same-name .txt BBCode file whenever a .mdbbcode document saves." checked={state.autoSyncMdbbcodeTxt} onChange={host.setAutoSyncMdbbcodeTxt} />
      <SettingRow label="Prose Font" hint="Visual and Hybrid text. Files set to Nexus keep default fonts in every mode.">
        <FontSelect label="Prose Font" fallback="Default" family={state.proseFont} families={families} onChange={family => host.setEditorFont('proseFont', family)} />
      </SettingRow>
      <SettingRow label="Source Font" hint="Follows your prose choice unless you pick one. Without a custom font, Source stays fixed-width.">
        <FontSelect label="Source Font" fallback="Follow Prose" family={state.sourceFont} families={families} onChange={family => host.setEditorFont('sourceFont', family)} />
      </SettingRow>
      <ChoiceRow label="Editor Width" hint="Page caps content at 800 px." choices={[['page', 'Page'], ['custom', 'Custom'], ['full', 'Full']]} value={state.viewportWidth} onChange={mode => host.setViewportWidth(mode)} />
      {state.viewportWidth === 'custom' && (
        <SettingRow label="Custom Width">
          <NumberField ariaLabel="Custom Width" unit="px" value={state.customWidth} {...CUSTOM_WIDTH_RANGE} step={10} enableMultipliers onChange={width => host.setViewportWidth('custom', width)} />
        </SettingRow>
      )}
      <ChoiceRow label="Document Outline" choices={[['off', 'Off'], ['floating', 'Float'], ['docked', 'Dock']]} value={state.outlineMode} onChange={host.setOutlineMode} />
      <SwitchRow label="Line Numbers" hint="Show source line numbers in Visual, Hybrid, and Source modes." checked={state.lineNumbers} onChange={host.setLineNumbers} />
      <ChoiceRow label="Properties Panel" hint="How the front matter panel opens in Visual and Hybrid." choices={[['remember', 'Remember'], ['expanded', 'Expanded'], ['collapsed', 'Collapsed']]} value={state.propertiesPanel} onChange={host.setPropertiesPanel} />
      <ChoiceRow label="Tab Close Button" hint="Close tabs with the X button on hover, middle-click, Ctrl+W, or right-click." choices={[['hover', 'On Hover'], ['off', 'Off']]} value={state.tabCloseButton} onChange={host.setTabCloseButton} />
      <SwitchRow label="Preview Tabs" hint="Single-clicking in Files reuses one italic Preview Tab until edited, double-clicked, dragged, or pinned." checked={state.previewTabs} onChange={host.setPreviewTabs} />
      <SwitchRow label="Collapse Sibling Folders" hint="Collapse open sibling folders in the Files sidebar when expanding another folder." checked={state.collapseSiblings} onChange={host.setCollapseSiblings} />
      <ChoiceRow label="Ligatures" hint="Render or replace sequences like ->, ---, and != (Aesthetic keeps raw Markdown; Replace converts as you type with Backspace revert)." choices={[['off', 'Off'], ['replace', 'Replace'], ['aesthetic', 'Aesthetic']]} value={state.ligatures} onChange={host.setLigatures} />
      <SwitchRow label="Code Block Word Wrap" hint="Wrap long lines inside code blocks instead of scrolling horizontally." checked={state.codeBlockWrap} onChange={host.setCodeBlockWrap} />
      <NumberRow label="Code Block Max Lines" hint="Collapse taller code blocks with a Show More button (0 turns collapse off)." unit="lines" value={state.codeBlockMaxLines} range={CODE_BLOCK_MAX_LINES_RANGE} step={5} onChange={host.setCodeBlockMaxLines} />

      <SectionTitle title="File Linking (@ / [[)" />
      <NumberRow label="Subfolder Depth" hint="Maximum subfolders below the workspace root to index (0–12)." unit="levels" value={state.linkSearch.maxDepth} range={LINK_DEPTH_RANGE} step={1} onChange={maxDepth => host.setLinkSearch({ maxDepth })} />
      <NumberRow label="Parent Folders Up" hint="Parent folders above the current file or unlocked root to include (0–6). Ignored when locked." unit="folders" value={state.linkSearch.maxUp} range={LINK_UP_RANGE} step={1} onChange={maxUp => host.setLinkSearch({ maxUp })} />
      <SwitchRow label="Link Hover Previews" hint="Show a 3-line excerpt underneath the link action bar when hovering local Markdown links." checked={state.linkHoverPreviews} onChange={host.setLinkHoverPreviews} />

      <SectionTitle title="Windows File Associations" />
      <p className="settings-hint">
        {isDev
          ? 'Markdown BBCode Dev never opens files from Windows. File types stay with Markdown BBCode.'
          : 'Opt-in per-user Open With and Windows Default Apps registration (no admin rights or Explorer context menu entries). Nothing is registered until you select an extension.'}
      </p>
      {!isDev && (
        <FileAssociationsPicker
          appName="Markdown BBCode"
          selectedIds={state.fileAssociations}
          status={state.fileAssociationsStatus ?? UNKNOWN_ASSOCIATIONS}
          presets={ASSOCIATION_PRESETS}
          onChangeSelected={host.setFileAssociations}
          onRefreshStatus={host.refreshFileAssociationsStatus}
          onOpenDefaultApps={host.openDefaultApps}
        />
      )}
    </>
  );
}
