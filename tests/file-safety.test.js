// ==> Section 1 - Exports Against The Recorded Results <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';
import { importBBCode } from '../src/bbcode-import.js';
import { EDIT_TARGET, isRecording, recordResult, recordedResult, safetyDocuments } from './file-safety/records.js';

function exportResult({ name, content }, target) {
  // An explicit format in the file would win over the target asked for here.
  const source = content.replace(/^bbcodeFormat: nexus$/m, `bbcodeFormat: ${target}`).replace(/^target: steam$/m, `target: ${target}`);
  const { bbcode, warnings } = documentToBBCodeWithWarnings(source, `C:\\${name}`, target);
  return { bbcode, warnings: [...warnings], importedBack: importBBCode(bbcode) };
}

for (const safetyDocument of safetyDocuments) {
  test(`file safety: ${safetyDocument.name} has one place to edit`, () => {
    assert.equal(safetyDocument.content.split(EDIT_TARGET).length, 2);
  });
  for (const target of ['nexus', 'steam']) {
    test(`file safety: ${safetyDocument.name} exports to ${target} as recorded`, () => {
      const key = `${safetyDocument.name} ${target}`;
      const result = JSON.parse(JSON.stringify(exportResult(safetyDocument, target)));
      if (isRecording) recordResult('exports', key, result);
      assert.deepEqual(result, recordedResult('exports', key));
    });
  }
}
