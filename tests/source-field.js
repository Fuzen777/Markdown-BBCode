// Source mode is a CodeMirror editor, so its text is read through SourceField instead of a form field's value.
import { expect as base } from '@playwright/test';

export const expect = base.extend({
  async toHaveSource(locator, expected) {
    let received;
    const read = async () => { received = await locator.evaluate(element => element.sourceField.value, undefined, { timeout: 5000 }); return received; };
    const matches = value => (expected instanceof RegExp ? expected.test(value) : value === expected);
    let pass = true;
    try { await base.poll(async () => matches(await read()), { timeout: 5000 }).toBe(!this.isNot); } catch { pass = false; }
    if (this.isNot) pass = !pass;
    return { pass, message: () => `Expected Source ${this.isNot ? 'not ' : ''}to be ${expected}\nReceived: ${JSON.stringify(received)}` };
  },
});

export const sourceText = page => page.locator('#markdown-source').evaluate(element => element.sourceField.value);
