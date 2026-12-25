import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isVersionToken,
  columnHasVersionTokens,
  parseNumericCell,
  createColumnComparator,
} from '../src/table-sort.js';

function sortColumn(values, { descending = false } = {}) {
  const compare = createColumnComparator(values, { descending });
  return [...values].sort(compare);
}

test('orders negative integers, decimals, signs, leading dots, and zero by value', () => {
  const input = ['10', '0.5', '-5', '0', '−10', '+3.5', '0.25', '-.25', '2', '-0.5', '.5'];
  const asc = sortColumn(input);
  assert.deepEqual(asc, ['−10', '-5', '-0.5', '-.25', '0', '0.25', '0.5', '.5', '2', '+3.5', '10']);

  const desc = sortColumn(input, { descending: true });
  assert.deepEqual(desc, ['10', '+3.5', '2', '0.5', '.5', '0.25', '0', '-.25', '-0.5', '-5', '−10']);

  const zeroTie = ['0', '-0', '0.0'];
  assert.deepEqual(sortColumn(zeroTie), ['0', '-0', '0.0']);
  assert.deepEqual(sortColumn(zeroTie, { descending: true }), ['0', '-0', '0.0']);
});

test('uses column-aware version detection for bare two-part dotted numbers', () => {
  assert.equal(isVersionToken('v1.2'), true);
  assert.equal(isVersionToken('1.2.0'), true);
  assert.equal(isVersionToken('1.10'), false);
  assert.equal(columnHasVersionTokens(['1.10', '1.9', '1.2']), false);
  assert.equal(columnHasVersionTokens(['1.10', '1.9', '1.2.0']), true);

  assert.deepEqual(sortColumn(['1.9', '1.10', '1.2']), ['1.10', '1.2', '1.9']);
  assert.deepEqual(sortColumn(['1.10', '2', '1.2.0', '1.9', '1', '1.2']), ['1', '1.2', '1.2.0', '1.9', '1.10', '2']);
  assert.deepEqual(sortColumn(['v1.10', 'v1.2', 'v1.9']), ['v1.2', 'v1.9', 'v1.10']);
});

test('supports decimal commas, thousands grouping, European notation, and space/underscore groups', () => {
  assert.deepEqual(
    sortColumn(['10,25', '1,5', '-2,5', '0,125', '1,50']),
    ['-2,5', '0,125', '1,5', '1,50', '10,25'],
  );
  assert.deepEqual(
    sortColumn(['1,234,567', '12,345', '900', '1,000']),
    ['900', '1,000', '12,345', '1,234,567'],
  );
  assert.deepEqual(
    sortColumn(['1.234,56', '999,5', '1 200', '1\u202F200,50', '1_000']),
    ['999,5', '1_000', '1 200', '1\u202F200,50', '1.234,56'],
  );
});

test('supports currency, percentages, and simple unit suffixes', () => {
  assert.deepEqual(
    sortColumn(['$1,200', '$10', '-$10', '$0.50', '$-5']),
    ['-$10', '$-5', '$0.50', '$10', '$1,200'],
  );
  assert.deepEqual(
    sortColumn(['12 €', '€5,50', '5,50 €', '-€2']),
    ['-€2', '€5,50', '5,50 €', '12 €'],
  );
  assert.deepEqual(
    sortColumn(['12 €', '€5,50', '5,50 €', '-€2'], { descending: true }),
    ['12 €', '€5,50', '5,50 €', '-€2'],
  );
  assert.deepEqual(
    sortColumn(['100%', '-2.5%', '+5%', '-10%']),
    ['-10%', '-2.5%', '+5%', '100%'],
  );
  assert.deepEqual(
    sortColumn(['10 kg', '2 kg', '2.5x', '0.5x', '100 km/h', '-5.5 m/s²']),
    ['-5.5 m/s²', '0.5x', '2 kg', '2.5x', '10 kg', '100 km/h'],
  );
});

test('preserves stability for same-affix equal values and breaks cross-unit ties deterministically', () => {
  const sameAffix = ['1', '1.0', '10 kg', '10.0 kg'];
  assert.deepEqual(sortColumn(sameAffix), ['1', '1.0', '10 kg', '10.0 kg']);
  assert.deepEqual(sortColumn(sameAffix, { descending: true }), ['10 kg', '10.0 kg', '1', '1.0']);

  assert.deepEqual(sortColumn(['10 lb', '10 kg']), ['10 kg', '10 lb']);
  assert.deepEqual(sortColumn(['10 kg', '10 lb'], { descending: true }), ['10 lb', '10 kg']);
});

test('keeps non-numeric patterns on natural sort', () => {
  assert.equal(parseNumericCell('2026-12-25'), null);
  assert.equal(parseNumericCell('10-20'), null);
  assert.equal(parseNumericCell('1920x1080'), null);
  assert.equal(parseNumericCell('Item 2'), null);
  assert.equal(parseNumericCell('3 apples'), null);
  assert.equal(parseNumericCell('100% done'), null);
  assert.equal(parseNumericCell('--5'), null);
  assert.equal(parseNumericCell('$10 €'), null);
  assert.equal(parseNumericCell('9'.repeat(400)), null);

  assert.deepEqual(sortColumn(['2026-12-25', '2026-01-02', '2025-11-30']), ['2025-11-30', '2026-01-02', '2026-12-25']);
  assert.deepEqual(sortColumn(['Item 10', 'Item 2', 'Item 1']), ['Item 1', 'Item 2', 'Item 10']);
});

test('groups numeric cells before text cells with empty cells last and preserves transitivity', () => {
  const mixed = ['Item 10', '', '-5', '10', 'Item 2', '0.5', '', 'alpha', '1,000'];
  assert.deepEqual(sortColumn(mixed), ['-5', '0.5', '10', '1,000', 'alpha', 'Item 2', 'Item 10', '', '']);
  assert.deepEqual(sortColumn(mixed, { descending: true }), ['Item 10', 'Item 2', 'alpha', '1,000', '10', '0.5', '-5', '', '']);

  const compare = createColumnComparator(mixed);
  for (const a of mixed) {
    for (const b of mixed) {
      for (const c of mixed) {
        if (compare(a, b) <= 0 && compare(b, c) <= 0) {
          assert.ok(compare(a, c) <= 0, `transitivity violated for ${a}, ${b}, ${c}`);
        }
      }
    }
  }
});
