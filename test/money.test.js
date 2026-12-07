import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCentsForInput, parseNairaToCents } from '../eventsFrontend-ui/js/money.js';

test('Naira amounts convert to whole cents without floating-point rounding', () => {
  for (const [input, expected] of [
    ['2500', 250000],
    ['2500.5', 250050],
    ['2500.50', 250050],
    ['2,500.50', 250050],
    ['0', 0],
    ['0.01', 1],
    ['90071992547409.91', Number.MAX_SAFE_INTEGER]
  ]) {
    assert.equal(parseNairaToCents(input), expected, input);
  }
});

test('invalid or unsafe Naira amounts are rejected', () => {
  for (const input of ['', ' ', '-1', '1.234', '1,00', '1,0000', '1.2.3', 'abc', '90071992547409.92']) {
    assert.equal(parseNairaToCents(input), null, input);
  }
});

test('stored cents format back to a precise editable Naira amount', () => {
  assert.equal(formatCentsForInput(250000), '2500');
  assert.equal(formatCentsForInput(250050), '2500.50');
  assert.equal(formatCentsForInput(1), '0.01');
});
