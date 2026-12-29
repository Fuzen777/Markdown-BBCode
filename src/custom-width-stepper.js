// ==> Section 1 - Custom Width Stepper <==
// The one Custom Width field, shared by the View menu and Settings.
import { createNumberStepper } from '@fuzen/ui/vanilla';
import { CUSTOM_WIDTH_RANGE } from './documents.js';

export function createCustomWidthStepper(value, onChange) {
  return createNumberStepper({
    value, onChange, ...CUSTOM_WIDTH_RANGE,
    step: 10, size: 'sm', unit: 'px', enableMultipliers: true, ariaLabel: 'Custom Width',
  });
}
