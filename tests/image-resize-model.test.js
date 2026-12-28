import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseImageWidth,
  computeSnappedWidth,
  parseSimpleImgTag,
  formatResizedImageMarkdown,
  clampZoom,
  stepLightboxZoom,
} from '../src/image-resize-model.js';
import { parseMarkdown, serializeMarkdown, bbcodeNode } from '../src/markdown.js';
import { findMarkdownImages, replaceMarkdownImageAt } from '../src/image-loader.js';

test('parseImageWidth and computeSnappedWidth enforce bounds and 25/50/75/100% snapping with Shift override', () => {
  assert.equal(parseImageWidth('320'), 320);
  assert.equal(parseImageWidth('320px'), 320);
  assert.equal(parseImageWidth('0'), null);
  assert.equal(parseImageWidth('-40'), null);
  assert.equal(parseImageWidth('auto'), null);

  assert.deepEqual(computeSnappedWidth(40, 800), { width: 80, snappedPercent: null });
  assert.deepEqual(computeSnappedWidth(950, 800), { width: 800, snappedPercent: 100 });
  assert.deepEqual(computeSnappedWidth(408, 800), { width: 400, snappedPercent: 50 });
  assert.deepEqual(computeSnappedWidth(408, 800, { shiftKey: true }), { width: 408, snappedPercent: null });
  assert.deepEqual(computeSnappedWidth(205, 800), { width: 200, snappedPercent: 25 });
  assert.deepEqual(computeSnappedWidth(592, 800), { width: 600, snappedPercent: 75 });
});

test('parseSimpleImgTag accepts safe standalone images and rejects unsafe attributes/schemes', () => {
  assert.deepEqual(
    parseSimpleImgTag('<img src="https://example.com/a.png" alt="Cover" width="360">'),
    { src: 'https://example.com/a.png', alt: 'Cover', title: null, width: 360 },
  );
  assert.equal(parseSimpleImgTag('<img src="https://example.com/a.png" onerror="alert(1)">'), null);
  assert.equal(parseSimpleImgTag('<img src="javascript:alert(1)">'), null);
  assert.equal(parseSimpleImgTag('<img src="https://example.com/a.png" style="width:100px">'), null);
  assert.equal(parseSimpleImgTag('<img src="data:image/png;base64,AAAA">'), null);
});

test('resized images round-trip as <img width="N">, untouched stay ![alt](url), and Nexus keeps [center]/[right][img]', () => {
  assert.equal(
    formatResizedImageMarkdown({ src: 'https://example.com/pic.png', alt: 'Pic', width: null }),
    '![Pic](https://example.com/pic.png)',
  );
  assert.equal(
    formatResizedImageMarkdown({ src: 'https://example.com/pic.png', alt: 'Pic', width: 320 }),
    '<img src="https://example.com/pic.png" alt="Pic" width="320">',
  );

  const plain = '![Hero](https://example.com/hero.png)';
  assert.equal(serializeMarkdown(parseMarkdown(plain)), plain);

  const resized = '<img src="https://example.com/hero.png" alt="Hero" width="420">';
  const resizedDoc = parseMarkdown(resized);
  assert.equal(resizedDoc.content[0].content[0].type, 'image');
  assert.equal(resizedDoc.content[0].content[0].attrs.width, 420);
  assert.equal(serializeMarkdown(resizedDoc), resized);
  assert.equal(bbcodeNode(resizedDoc), '[img]https://example.com/hero.png[/img]');

  const centered = '<div style="text-align: center">\n\n<img src="https://example.com/hero.png" alt="Hero" width="420">\n\n</div>';
  assert.equal(bbcodeNode(parseMarkdown(centered)), '[center][img]https://example.com/hero.png[/img][/center]');

  const hits = findMarkdownImages(resized);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].width, 420);
  assert.equal(
    replaceMarkdownImageAt(resized, 0, { src: 'https://example.com/hero.png', alt: 'Hero', width: null }),
    '![Hero](https://example.com/hero.png)',
  );
});

test('lightbox zoom helpers clamp and step predictably', () => {
  assert.equal(clampZoom(0.05), 0.25);
  assert.equal(clampZoom(12), 5);
  assert.equal(stepLightboxZoom(1, 1), 1.25);
  assert.equal(stepLightboxZoom(1, -1), 0.8);
});
