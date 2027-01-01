// ==> Section 1 - One Lint Rule And Its Options <==
import { useState } from 'react';
import { Button, Input, Select } from '@fuzen/ui/react';
import { FILE_TYPE_RULE_NOTES } from '../lint/lint-config.js';
import { AppIcon } from '../react/app-icon.tsx';
import { NumberField } from '../react/number-field.tsx';
import { optionInputValue, parseOptionInput, resolveRuleState, withOption } from './lint-rule-catalog.js';

export interface RuleOption {
  name: string;
  description: string;
  editor: 'checkbox' | 'select' | 'number' | 'numbers' | 'list' | 'text';
  choices: (string | number | boolean)[];
  default: unknown;
  min?: number;
  step?: number;
}
export interface LintRule {
  id: string;
  aliases: string[];
  description: string;
  category: string;
  docs?: string;
  options: RuleOption[];
}
export interface RuleState { enabled: boolean; severity: 'warning' | 'error'; options: Record<string, unknown> }

const SEVERITY_OPTIONS = [{ value: 'warning', label: 'Warning' }, { value: 'error', label: 'Error' }] as const;
const ruleNotes = FILE_TYPE_RULE_NOTES as Record<string, string>;

function TextOption({ label, option, value, disabled, onChange }: { label: string; option: RuleOption; value: string; disabled: boolean; onChange: (value: unknown) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const commit = () => {
    if (draft === null) return;
    const parsed = parseOptionInput(option, draft);
    if (parsed === undefined) { setFailures(count => count + 1); return; }
    setDraft(null);
    setFailures(0);
    onChange(parsed);
  };
  return (
    <Input
      size="sm"
      aria-label={label}
      placeholder={option.editor === 'text' ? undefined : 'Comma-Separated'}
      disabled={disabled}
      invalid={failures > 0}
      shakeKey={failures}
      value={draft ?? value}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
    />
  );
}

function OptionField({ rule, state, option, onChange }: { rule: LintRule; state: RuleState; option: RuleOption; onChange: (state: RuleState) => void }) {
  const value = optionInputValue(option, state.options[option.name]);
  const label = `${rule.id} ${option.name}`;
  const disabled = !state.enabled;
  const save = (next: unknown) => onChange(withOption(state, option, next) as RuleState);
  const editor = () => {
    if (option.editor === 'checkbox') return <input type="checkbox" aria-label={label} disabled={disabled} checked={Boolean(value)} onChange={event => save(event.target.checked)} />;
    if (option.editor === 'select') {
      // Some choices are not text, such as true beside "atx".
      const options = option.choices.map(choice => ({ value: String(choice), label: String(choice) }));
      return <Select size="sm" ariaLabel={label} disabled={disabled} options={options} value={String(value)} onChange={next => save(parseOptionInput(option, option.choices.find(choice => String(choice) === next)))} />;
    }
    if (option.editor === 'number' && typeof value === 'number') {
      return <NumberField size="sm" ariaLabel={label} disabled={disabled} value={value} min={option.min} step={option.step ?? 1} onChange={next => save(parseOptionInput(option, next))} />;
    }
    return <TextOption label={label} option={option} disabled={disabled} value={String(value)} onChange={save} />;
  };
  return (
    <div className="rule-option">
      <span className="rule-option-name">{option.name}</span>
      {editor()}
      <span className="settings-hint">{option.description}</span>
    </div>
  );
}

export function RuleCard({ rule, config, modified, expanded, onExpand, onChange, onReset, onOpenDocs }: {
  rule: LintRule;
  config: unknown;
  modified: boolean;
  expanded: boolean;
  onExpand: (open: boolean) => void;
  onChange: (state: RuleState) => void;
  onReset: () => void;
  onOpenDocs: (url: string) => void;
}) {
  const state = resolveRuleState(config, rule) as RuleState;
  const { docs } = rule;
  return (
    <div className={`rule-card${state.enabled ? '' : ' disabled'}${modified ? ' modified' : ''}`} role="listitem" data-rule={rule.id}>
      <div className="rule-head">
        <label className="rule-toggle">
          <input type="checkbox" aria-label={`Enable ${rule.id}`} checked={state.enabled} onChange={event => onChange({ ...state, enabled: event.target.checked })} />
          <span className="rule-id">{rule.id}</span>
          <span className="rule-alias">{rule.aliases.join(' / ')}</span>
        </label>
        <span className="rule-description" data-tooltip={rule.description}>{rule.description}</span>
        <Select size="sm" className="rule-severity" ariaLabel={`${rule.id} Severity`} disabled={!state.enabled} options={SEVERITY_OPTIONS} value={state.severity} onChange={severity => onChange({ ...state, severity })} />
        <Button size="sm" variant="ghost" aria-label={`Reset ${rule.id}`} tooltip={`Reset ${rule.id} To Preset`} disabled={!modified} onClick={onReset}>Reset</Button>
        {docs && <Button size="sm" variant="ghost" className="rule-docs" aria-label={`Open ${rule.id} Documentation`} tooltip={`Open ${rule.id} Documentation`} icon={<AppIcon name="open_in_new" />} onClick={() => onOpenDocs(docs)} />}
      </div>
      {ruleNotes[rule.id] && <p className="settings-hint rule-note">{ruleNotes[rule.id]}</p>}
      {rule.options.length > 0 && (
        <details className="rule-options" open={expanded} onToggle={event => { if (event.currentTarget.open !== expanded) onExpand(event.currentTarget.open); }}>
          <summary>Options ({rule.options.length})</summary>
          {expanded && rule.options.map(option => <OptionField key={option.name} rule={rule} state={state} option={option} onChange={onChange} />)}
        </details>
      )}
    </div>
  );
}
