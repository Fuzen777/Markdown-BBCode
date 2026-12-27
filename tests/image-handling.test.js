import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageUrl, markdownToBBCode, parseMarkdown, serializeMarkdown } from '../src/markdown.js';
import { replaceMarkdownImageAt } from '../src/image-loader.js';

test('MDBB-030: isImageUrl recognizes extensionless CDN URLs while rejecting normal pages', () => {
  assert.equal(isImageUrl('https://images.steamusercontent.com/ugc/2484385094933417632/4215D3C2B049A0522A9E/'), true);
  assert.equal(isImageUrl('https://cdn.discordapp.com/attachments/123456/789012/screenshot?ex=6789&is=6789&hm=abcd'), true);
  assert.equal(isImageUrl('https://i.imgur.com/AbCdEfG'), true);
  assert.equal(isImageUrl('https://staticdelivery.nexusmods.com/mods/1704/images/12345/12345-1700000000-123456'), true);
  assert.equal(isImageUrl('https://github.com/user-attachments/assets/abc-123-def'), true);
  assert.equal(isImageUrl('https://example.com/articles/mod-guide'), false);
  assert.equal(isImageUrl('https://github.com/Fuzen777/Markdown-BBCode'), false);
});

test('MDBB-030: replaceMarkdownImageAt edits and deletes standalone, multiple, and linked images cleanly', () => {
  const single = 'Look at ![Old Alt](https://cdn.example.test/pic?sig=1&exp=2) here.';
  assert.equal(
    replaceMarkdownImageAt(single, 0, { src: 'https://cdn.example.test/new.png', alt: 'New [Alt]' }),
    'Look at ![New [Alt\\]](https://cdn.example.test/new.png) here.',
  );
  assert.equal(replaceMarkdownImageAt(single, 0, null), 'Look at  here.');

  const linked = '[![Thumb](https://img.example.test/a.png)](https://nexusmods.com/skyrim/mods/1)';
  assert.equal(
    replaceMarkdownImageAt(linked, 0, { src: 'https://img.example.test/b.png', alt: 'Updated' }),
    '[![Updated](https://img.example.test/b.png)](https://nexusmods.com/skyrim/mods/1)',
  );
  assert.equal(replaceMarkdownImageAt(linked, 0, null), '');

  const multi = 'One ![a](https://a.test/1.png) and ![b](https://b.test/2.png)';
  assert.equal(
    replaceMarkdownImageAt(multi, 1, { src: 'https://b.test/2b.png', alt: 'two' }),
    'One ![a](https://a.test/1.png) and ![two](https://b.test/2b.png)',
  );
});

test('MDBB-030: Nexus BBCode export preserves outer links around images and encodes brackets in URLs', () => {
  assert.equal(
    markdownToBBCode('[![Shot](https://img.example.test/pic.png)](https://example.com/full)', 'nexus'),
    '[url=https://example.com/full][img]https://img.example.test/pic.png[/img][/url]',
  );
  assert.equal(
    markdownToBBCode('![Shot](https://example.com/img[1].png)', 'nexus'),
    '[img]https://example.com/img%5B1%5D.png[/img]',
  );
});

test('MDBB-075: links and formatting around images are written back', () => {
  for (const source of [
    '[![i](a.png)](https://x.test)',
    '[![i](a.png "Title")](https://x.test)',
    'a [![i](a.png)](https://x.test) [![j](b.png)](https://y.test) b',
    '[before ![i](a.png) after](https://x.test)',
    '**![i](a.png)**',
    '**before ![i](a.png) after**',
    '==![i](a.png)==',
    '[![i][pic]](https://x.test)\n\n[pic]: a.png',
    '[![i](a.png)][site]\n\n[site]: https://x.test',
    '- [![i](a.png)](https://x.test)',
    '![i](a.png)',
  ]) assert.equal(serializeMarkdown(parseMarkdown(source)), source);
  assert.match(serializeMarkdown(parseMarkdown('| h |\n| --- |\n| [![i](a.png)](https://x.test) |')), /\| \[!\[i\]\(a\.png\)\]\(https:\/\/x\.test\) \|/);
});

test('MDBB-075: code formatting over an image never turns the image into literal text', () => {
  const code = [{ type: 'code' }];
  const image = { type: 'image', attrs: { src: 'a.png', alt: 'i' }, marks: code };
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one', marks: code }, image, { type: 'text', text: 'two', marks: code }] }] };
  assert.equal(serializeMarkdown(doc), '`one`![i](a.png)`two`');
});
