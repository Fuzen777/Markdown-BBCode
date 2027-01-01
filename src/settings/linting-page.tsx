// ==> Section 1 - Linting Page <==
import { useEffect, useState } from 'react';
import { Input, Select } from '@fuzen/ui/react';
import { BBCODE_SCOPES, LINT_DEBOUNCE_RANGE, LINT_LARGE_FILE_RANGE, LINT_PRESETS, resolveBaseLintConfig } from '../lint/lint-config.js';
import { LINT_CATEGORIES, buildRuleCatalog, overrideForState, ruleMatchesSearch, withOverride } from './lint-rule-catalog.js';
import { RuleCard, type LintRule, type RuleState } from './rule-card.tsx';
import { NumberRow, SectionTitle, SettingRow, SwitchRow } from './settings-rows.tsx';
import type { LintRules, ProjectLintState, SettingsHost, SettingsState } from './settings-host.ts';

export interface RuleView {
  query: string;
  category: string;
  onlyModified: boolean;
  /** The rules whose options are unfolded. */
  expanded: readonly string[];
}
export const INITIAL_RULE_VIEW: RuleView = { query: '', category: '', onlyModified: false, expanded: [] };

const ALL_CATEGORIES = 'all';
const CATEGORY_OPTIONS = [{ value: ALL_CATEGORIES, label: 'All Categories' }, ...LINT_CATEGORIES.map(category => ({ value: category, label: category }))];
const PRESET_OPTIONS = LINT_PRESETS.map(preset => ({ value: preset.id, label: preset.label }));
const SCOPE_OPTIONS = BBCODE_SCOPES.map(scope => ({ value: scope.id, label: scope.label }));

/** What to say about the project's own markdownlint file, and whether it is in use. */
function projectNotice(project: ProjectLintState, useProject: boolean) {
  if (project.error) return { warning: true, text: `Could not read ${project.path}: ${project.error} These settings apply instead.` };
  if (project.unsupported) return { warning: true, text: `Found ${project.path}. Only .markdownlint.jsonc and .markdownlint.json are supported, so these settings apply.` };
  if (!useProject) return { warning: true, text: `Ignoring ${project.path} while Use Project Config is off.` };
  return { warning: !project.config, text: `Using ${project.path} as base (read-only). Rule changes save as portable overrides.` };
}

/** The rules, and the config of the chosen preset. Both load the first time the page shows. */
function useRuleSource(host: SettingsHost, preset: string) {
  const [catalog, setCatalog] = useState<LintRule[] | null>(null);
  const [loadedPreset, setLoadedPreset] = useState<{ id: string; config: LintRules } | null>(null);
  useEffect(() => {
    let shown = true;
    void import('markdownlint-config-schema').then(schema => { if (shown) setCatalog(buildRuleCatalog(schema.default) as LintRule[]); });
    return () => { shown = false; };
  }, []);
  useEffect(() => {
    let shown = true;
    void host.loadPresetConfig(preset).then(config => { if (shown) setLoadedPreset({ id: preset, config }); });
    return () => { shown = false; };
  }, [host, preset]);
  return { catalog, presetConfig: loadedPreset?.id === preset ? loadedPreset.config : null };
}

export function LintingPage({ state, host, view, onViewChange }: { state: SettingsState; host: SettingsHost; view: RuleView; onViewChange: (view: RuleView) => void }) {
  const { lint, project } = state;
  const useProject = lint.useProjectConfig !== false;
  const projectConfig = useProject ? project?.config : null;
  const notice = project && projectNotice(project, useProject);
  return (
    <>
      <SectionTitle title="Linting" />
      <SwitchRow label="Enable Markdown Linting" hint="Checks the open document with markdownlint in the background." checked={lint.enabled} onChange={host.setLintEnabled} />
      <SwitchRow label="Show Inline Markers" hint="Marks problem blocks in Visual and Hybrid, underlines them in the active Hybrid block and adds ticks to the floating outline." checked={lint.markers} onChange={markers => void host.updateLint({ markers })} />
      <SwitchRow label="Fix Trailing Spaces When Leaving a Block (MD009)" checked={lint.autoFixMD009} onChange={autoFixMD009 => void host.updateLint({ autoFixMD009 })} />
      <SettingRow label="BBCode Export Warnings" hint="What the Nexus or Steam export would drop or change, up to 100 KB. A file’s bbcodeLint front matter overrides this.">
        <Select ariaLabel="BBCode Export Warnings" options={SCOPE_OPTIONS} value={lint.bbcodeScope} onChange={bbcodeScope => void host.updateLint({ bbcodeScope })} />
      </SettingRow>
      <NumberRow label="Lint Delay" hint="Wait after the last keystroke, 150 to 2000 ms." unit="ms" value={lint.debounceMs} range={LINT_DEBOUNCE_RANGE} step={50} onChange={debounceMs => void host.updateLint({ debounceMs })} />
      <NumberRow label="Large File Threshold" hint="Larger documents lint only on demand, 50 to 5000 KB." unit="KB" value={lint.largeFileKB} range={LINT_LARGE_FILE_RANGE} step={50} onChange={largeFileKB => void host.updateLint({ largeFileKB })} />
      <SwitchRow label="Use Project Config" hint="Use ancestor .markdownlint.json(c) files as the base config; rule changes below save as portable overrides." checked={useProject} onChange={useProjectConfig => void host.updateLint({ useProjectConfig })} />

      <SectionTitle title="Rules">
        <div className="settings-inline-field">
          Preset
          <Select ariaLabel="Preset" disabled={Boolean(projectConfig)} options={PRESET_OPTIONS} value={lint.preset} onChange={preset => void host.updateLint({ preset })} />
        </div>
      </SectionTitle>
      {notice && <div className={`settings-notice${notice.warning ? ' warning' : ''}`} role="status">{notice.text}</div>}
      <RuleBrowser state={state} host={host} view={view} onViewChange={onViewChange} projectConfig={projectConfig} />
    </>
  );
}

// ==> Section 2 - Rule Browser <==
function RuleBrowser({ state, host, view, onViewChange, projectConfig }: {
  state: SettingsState;
  host: SettingsHost;
  view: RuleView;
  onViewChange: (view: RuleView) => void;
  projectConfig: LintRules | null | undefined;
}) {
  const { lint } = state;
  const { catalog, presetConfig } = useRuleSource(host, lint.preset);
  if (!catalog || !presetConfig) return <p className="settings-hint">Loading rules…</p>;

  const baseConfig = projectConfig ?? presetConfig;
  const config = resolveBaseLintConfig({ presetConfig, projectConfig, useProjectConfig: Boolean(projectConfig), rules: lint.rules });
  const visible = catalog.filter(rule => ruleMatchesSearch(rule, view.query)
    && (!view.category || rule.category === view.category)
    && (!view.onlyModified || rule.id in lint.rules));
  // Read again when it is saved: another rule may have changed since this was drawn.
  const saveOverride = (rule: LintRule, override: unknown) => host.updateLint({ rules: withOverride(host.getState().lint.rules, rule.id, override) });
  const toggleExpanded = (id: string, open: boolean) => onViewChange({ ...view, expanded: open ? [...view.expanded, id] : view.expanded.filter(entry => entry !== id) });

  return (
    <div className="settings-rules">
      <div className="rule-toolbar">
        <Input type="search" wrapperClassName="settings-search" placeholder="Search Rules" aria-label="Search Rules" value={view.query} onChange={event => onViewChange({ ...view, query: event.target.value })} />
        <Select ariaLabel="Category" options={CATEGORY_OPTIONS} value={view.category || ALL_CATEGORIES} onChange={category => onViewChange({ ...view, category: category === ALL_CATEGORIES ? '' : category })} />
        <label className="settings-check">
          <input type="checkbox" checked={view.onlyModified} onChange={event => onViewChange({ ...view, onlyModified: event.target.checked })} />
          Only Modified
        </label>
        <span className="settings-rule-count" aria-live="polite">{visible.length} {visible.length === 1 ? 'Rule' : 'Rules'}</span>
      </div>
      <div className="rule-list" role="list" aria-label="Lint Rules">
        {visible.map(rule => (
          <RuleCard
            key={rule.id}
            rule={rule}
            config={config}
            modified={rule.id in lint.rules}
            expanded={view.expanded.includes(rule.id)}
            onExpand={open => toggleExpanded(rule.id, open)}
            onChange={(next: RuleState) => void saveOverride(rule, overrideForState(baseConfig, rule, next))}
            onReset={() => void saveOverride(rule, undefined)}
            onOpenDocs={host.openUrl}
          />
        ))}
        {!visible.length && <p className="settings-hint rule-empty">No rules match these filters.</p>}
      </div>
    </div>
  );
}
