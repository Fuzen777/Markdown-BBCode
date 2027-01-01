// ==> Section 1 - Prompts Page <==
// Lists every prompt that offers Don't Show This Again; switching one on brings a dismissed one back.
import { Button } from '@fuzen/ui/react';
import { DISMISSABLE_PROMPTS } from '../prompts.js';
import { SectionTitle, SwitchRow } from './settings-rows.tsx';
import type { SettingsHost, SettingsState } from './settings-host.ts';

const CHOICE_LABELS: Record<string, string> = { fix: 'Fix Anyway', source: 'Switch to Source', continue: 'Continue Export', import: 'Import' };

export function PromptsPage({ state, host }: { state: SettingsState; host: SettingsHost }) {
  const dismissed = state.dismissedPrompts || {};
  return (
    <>
      <SectionTitle title="Prompts">
        <Button size="sm" variant="secondary" disabled={!Object.keys(dismissed).length} onClick={() => host.resetPrompts()}>Reset All</Button>
      </SectionTitle>
      <p className="settings-hint">Confirmations you chose not to see again. Data-loss and conflict prompts always show.</p>
      {DISMISSABLE_PROMPTS.map(prompt => {
        const choice = dismissed[prompt.id];
        const status = choice ? `Skipped: answers ${CHOICE_LABELS[choice] || choice} automatically.` : 'Shown when needed.';
        return <SwitchRow key={prompt.id} label={`Show ${prompt.label}`} hint={`${prompt.description} ${status}`} checked={!choice} onChange={shown => host.setPromptShown(prompt.id, shown)} />;
      })}
    </>
  );
}
