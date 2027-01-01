// ==> Section 1 - Recorded File Safety Results <==
// documents/ holds the files every check opens, and recorded.json what the app made of them before the interface moved to React.
// A difference means saved files or exports changed. Record again with `RECORD_FILE_SAFETY=1` only when that change is wanted.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const documentsFolder = new URL('./documents/', import.meta.url);
const recordedFile = new URL('./recorded.json', import.meta.url);

export const EDIT_TARGET = 'Edit target.';
export const isRecording = process.env.RECORD_FILE_SAFETY === '1';

export const safetyDocuments = readdirSync(documentsFolder).sort()
  .map(name => ({ name, content: readFileSync(new URL(name, documentsFolder), 'utf8') }));

function readRecorded() {
  try { return JSON.parse(readFileSync(recordedFile, 'utf8')); } catch { return {}; }
}

export function recordedResult(section, key) { return readRecorded()[section]?.[key]; }

export function recordResult(section, key, value) {
  const recorded = readRecorded();
  (recorded[section] ??= {})[key] = value;
  writeFileSync(recordedFile, JSON.stringify(recorded, null, 2) + '\n');
}
