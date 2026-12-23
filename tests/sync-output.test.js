// ==> Section 1 - Sync Output Parsing, Resolution & Execution <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSyncFormat,
  normalizeSyncTargets,
  serializeSyncTargets,
  readSyncToProperty,
  resolveSyncTargetPath,
  resolveSyncTargets,
  renderSyncContent,
  syncDocumentOutputs,
} from '../src/sync-output.js';
import { DocumentStore, normalizeAutoSyncMdbbcodeTxt } from '../src/documents.js';
import { backendFixture } from './backend.js';

test('syncTo normalization and serialization preserve formats and flag invalid ones', () => {
  assert.equal(normalizeSyncFormat('PLAIN'), 'plain');
  assert.equal(normalizeSyncFormat('markdown'), 'markdown');
  assert.equal(normalizeSyncFormat('bogus'), 'bbcode');

  assert.deepEqual(normalizeSyncTargets('.txt'), [{ path: '.txt', format: 'bbcode', invalidFormat: null }]);
  assert.deepEqual(normalizeSyncTargets(['.txt', { path: 'plain.txt', format: 'Plain' }]), [
    { path: '.txt', format: 'bbcode', invalidFormat: null },
    { path: 'plain.txt', format: 'plain', invalidFormat: null },
  ]);
  assert.deepEqual(normalizeSyncTargets({ path: 'out.txt', format: 'rtf' }), [
    { path: 'out.txt', format: 'bbcode', invalidFormat: 'rtf' },
  ]);
  assert.deepEqual(normalizeSyncTargets(['', '   ', { path: '' }]), []);

  assert.equal(serializeSyncTargets([]), null);
  assert.equal(serializeSyncTargets([{ path: '.txt', format: 'bbcode' }]), '.txt');
  assert.deepEqual(
    serializeSyncTargets([{ path: '.txt', format: 'bbcode' }, { path: 'other.bbcode', format: 'bbcode' }]),
    ['.txt', 'other.bbcode'],
  );
  assert.deepEqual(
    serializeSyncTargets([{ path: '.txt', format: 'bbcode' }, { path: 'plain.txt', format: 'plain' }]),
    [{ path: '.txt', format: 'bbcode' }, { path: 'plain.txt', format: 'plain' }],
  );

  assert.deepEqual(readSyncToProperty('---\nsyncTo: description.txt\n---\nBody'), [
    { path: 'description.txt', format: 'bbcode', invalidFormat: null },
  ]);
  assert.deepEqual(readSyncToProperty('---\nsyncTo:\n  - path: a.txt\n    format: plain\n  - path: b.md\n    format: markdown\n---\nBody'), [
    { path: 'a.txt', format: 'plain', invalidFormat: null },
    { path: 'b.md', format: 'markdown', invalidFormat: null },
  ]);
  assert.deepEqual(readSyncToProperty('# No front matter\n'), []);
  assert.deepEqual(readSyncToProperty('---\nsyncTo: [\n---\nBody'), []);
});

test('sync target path resolution handles sibling extensions, relative paths, Windows, UNC and rejections', () => {
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\description.mdbbcode', '.txt'), {
    path: 'C:\\Mod\\description.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\description.mdbbcode', '.steam.txt'), {
    path: 'C:\\Mod\\description.steam.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\docs\\guide.md', 'out.txt'), {
    path: 'C:\\Mod\\docs\\out.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\docs\\guide.md', '..\\dist\\out.txt'), {
    path: 'C:\\Mod\\dist\\out.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\docs\\guide.md', 'D:\\Export\\out.txt'), {
    path: 'D:\\Export\\out.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\guide.md', '\\\\server\\share\\dir\\..\\out.txt'), {
    path: '\\\\server\\share\\out.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('C:\\Mod\\guide.md', 'C:\\..\\..\\out.txt'), {
    path: 'C:\\out.txt',
    error: null,
  });
  assert.deepEqual(resolveSyncTargetPath('/mods/guide.md', '../out.txt'), {
    path: '/out.txt',
    error: null,
  });

  assert.match(resolveSyncTargetPath(null, '.txt').error, /Save this document/);
  assert.match(resolveSyncTargetPath(null, 'out.txt').error, /Save this document/);
  assert.match(resolveSyncTargetPath('C:\\Mod\\guide.md', 'folder/').error, /not a folder/);
  assert.match(resolveSyncTargetPath('C:\\Mod\\guide.md', 'bad?.txt').error, /Invalid/);
  assert.match(resolveSyncTargetPath('C:\\Mod\\guide.md', 'C:\\').error, /not a folder/);
  assert.match(resolveSyncTargetPath('C:\\Mod\\guide.md', 'C:\\dir\\..').error, /filename/);
  assert.match(resolveSyncTargetPath('C:\\Mod\\guide.md', '..').error, /not a folder/);
});

test('explicit syncTo overrides global .mdbbcode to .txt rule when resolving the same target', () => {
  const source = '---\nsyncTo:\n  - path: .txt\n    format: plain\n---\n\n**Hello**\n';
  const targets = resolveSyncTargets({
    sourcePath: 'C:\\Mod\\description.mdbbcode',
    source,
    autoSyncMdbbcodeTxt: true,
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].resolvedPath, 'C:\\Mod\\description.txt');
  assert.equal(targets[0].format, 'plain');
  assert.equal(targets[0].origin, 'frontmatter');

  const mdTargets = resolveSyncTargets({
    sourcePath: 'C:\\Mod\\readme.md',
    source: '**Hello**\n',
    autoSyncMdbbcodeTxt: true,
  });
  assert.equal(mdTargets.length, 0);
});

test('renderSyncContent supports bbcode (respecting bbcodeFormat), plain text, and markdown body', () => {
  const source = '---\nbbcodeFormat: steam\n---\n\n# Title\n\n**Bold** text\n';
  assert.equal(renderSyncContent(source, 'C:\\Mod\\guide.mdbbcode', 'bbcode', 'nexus').content, '[h1]Title[/h1]\n[b]Bold[/b] text');
  assert.equal(renderSyncContent(source, 'C:\\Mod\\guide.mdbbcode', 'plain', 'nexus').content, 'Title\nBold text');
  assert.equal(renderSyncContent(source, 'C:\\Mod\\guide.mdbbcode', 'markdown', 'nexus').content, '# Title\n\n**Bold** text\n');

  const ordinary = '# Heading\n\n**Word**\n';
  assert.equal(renderSyncContent(ordinary, 'C:\\Mod\\guide.md', 'bbcode', 'nexus').content, '[size=6][b]Heading[/b][/size]\n[b]Word[/b]');
});

test('syncDocumentOutputs creates, updates, skips unchanged, retries conflict, and enforces safety guards', async () => {
  const backend = backendFixture();
  const baseSource = [
    '---',
    'syncTo:',
    '  - path: .txt',
    '    format: bbcode',
    '  - path: plain.txt',
    '    format: plain',
    '  - path: body.md',
    '    format: markdown',
    '  - path: C:\\Mod\\description.mdbbcode',
    '    format: markdown',
    '  - path: open.txt',
    '    format: plain',
    '  - path: imported.txt',
    '    format: plain',
    '---',
    '',
    '# Mod',
    '',
    '**Ready**',
    '',
  ].join('\n');
  const doc = {
    id: 'doc-1',
    path: 'C:\\Mod\\description.mdbbcode',
    content: baseSource,
    importedFrom: 'C:\\Mod\\imported.txt',
  };
  const openOther = { id: 'doc-2', path: 'C:\\Mod\\open.txt', open: true };

  const first = await syncDocumentOutputs({
    backend,
    documentRecord: doc,
    documents: [doc, openOther],
    defaultBBCodeTarget: 'nexus',
  });
  assert.equal(first.synced.length, 3);
  assert.equal(first.synced.every(item => item.status === 'created'), true);
  assert.equal(first.errors.length, 3);
  assert.match(first.errors[0].message, /source file itself/);
  assert.match(first.errors[1].message, /open in another tab/);
  assert.match(first.errors[2].message, /original imported file/);
  assert.equal(backend.files.get('C:\\Mod\\description.txt').content, '[size=6][b]Mod[/b][/size]\n[b]Ready[/b]');
  assert.equal(backend.files.get('C:\\Mod\\plain.txt').content, 'Mod\nReady');
  assert.equal(backend.files.get('C:\\Mod\\body.md').content, '# Mod\n\n**Ready**\n');

  // Re-running with identical content skips writes.
  const second = await syncDocumentOutputs({ backend, documentRecord: doc, documents: [doc, openOther] });
  assert.equal(second.synced.length, 0);
  assert.equal(second.unchanged.length, 3);

  // Overwrites target one-way even if target changed externally.
  const prevRev = backend.files.get('C:\\Mod\\description.txt').revision;
  await backend.saveFile('C:\\Mod\\description.txt', 'external edit', prevRev);
  const third = await syncDocumentOutputs({ backend, documentRecord: doc, documents: [doc, openOther] });
  assert.equal(third.synced.length, 1);
  assert.equal(third.synced[0].status, 'updated');
  assert.equal(backend.files.get('C:\\Mod\\description.txt').content, '[size=6][b]Mod[/b][/size]\n[b]Ready[/b]');

  // Invalid BBCode format fails only the bbcode target while plain/markdown still sync.
  const brokenDoc = {
    id: 'doc-3',
    path: 'C:\\Mod\\broken.mdbbcode',
    content: '---\nbbcodeFormat: forum\nsyncTo:\n  - path: .txt\n    format: bbcode\n  - path: broken-plain.txt\n    format: plain\n---\n\n**Still Syncs**\n',
  };
  const brokenResult = await syncDocumentOutputs({ backend, documentRecord: brokenDoc, documents: [brokenDoc] });
  assert.equal(brokenResult.errors.length, 1);
  assert.match(brokenResult.errors[0].message, /Unsupported Target: forum/);
  assert.equal(brokenResult.synced.length, 1);
  assert.equal(backend.files.get('C:\\Mod\\broken-plain.txt').content, 'Still Syncs');

  // Non-fatal BBCode warnings do not block writes.
  const warnDoc = {
    id: 'doc-4',
    path: 'C:\\Mod\\warn.mdbbcode',
    content: '---\nbbcodeFormat: steam\nsyncTo: .txt\n---\n\nUse `code` here\n',
  };
  const warnResult = await syncDocumentOutputs({ backend, documentRecord: warnDoc, documents: [warnDoc] });
  assert.equal(warnResult.errors.length, 0);
  assert.equal(warnResult.synced.length, 1);
  assert.ok(warnResult.warnings.length > 0);
  assert.equal(backend.files.get('C:\\Mod\\warn.txt').content, 'Use code here');
});

test('syncDocumentOutputs retries once when a target experiences a concurrent save conflict', async () => {
  const base = backendFixture();
  await base.saveFile('C:\\Mod\\guide.txt', 'old', null);
  let conflictedOnce = false;
  const flakyBackend = {
    ...base,
    async saveFile(path, content, expectedRevision) {
      if (!conflictedOnce) {
        conflictedOnce = true;
        await base.saveFile(path, 'external race', base.files.get(path).revision);
        throw { kind: 'conflict', message: 'Race' };
      }
      return base.saveFile(path, content, expectedRevision);
    },
  };
  const doc = { id: 'doc-r', path: 'C:\\Mod\\guide.mdbbcode', content: '**Updated**' };
  const result = await syncDocumentOutputs({
    backend: flakyBackend,
    documentRecord: doc,
    documents: [doc],
    autoSyncMdbbcodeTxt: true,
  });
  assert.equal(result.errors.length, 0);
  assert.equal(result.synced.length, 1);
  assert.equal(base.files.get('C:\\Mod\\guide.txt').content, '[b]Updated[/b]');
});

test('DocumentStore persists autoSyncMdbbcodeTxt (default false) without altering preferences or persisting outputSync', async () => {
  assert.equal(normalizeAutoSyncMdbbcodeTxt(undefined), false);
  assert.equal(normalizeAutoSyncMdbbcodeTxt(true), true);
  assert.equal(normalizeAutoSyncMdbbcodeTxt('yes'), false);

  const backend = backendFixture();
  const store = new DocumentStore(backend);
  assert.equal(store.autoSyncMdbbcodeTxt, false);
  const originalPrefs = structuredClone(store.preferences);
  const doc = store.add('Hello');
  doc.outputSync = { syncedCount: 1, totalCount: 1, errors: [], warnings: [] };
  store.autoSyncMdbbcodeTxt = true;
  await store.persist();

  const restored = new DocumentStore(backend);
  await restored.restore();
  assert.equal(restored.autoSyncMdbbcodeTxt, true);
  assert.deepEqual(restored.preferences, originalPrefs);
  assert.equal('outputSync' in restored.documents[0], false);
});
