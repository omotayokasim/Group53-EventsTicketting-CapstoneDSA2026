import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import { mergeSort } from '../src/domain/sorting.js';

test('mergeSort sorts numbers in ascending order by default', () => {
  assert.deepEqual(mergeSort([5, 2, 9, 1, 5, 6]), [1, 2, 5, 5, 6, 9]);
});

test('mergeSort handles empty and single-item arrays', () => {
  assert.deepEqual(mergeSort([]), []);
  assert.deepEqual(mergeSort([42]), [42]);
});

test('mergeSort is stable and does not mutate the original array', () => {
  const people = [
    { name: 'a', age: 30 },
    { name: 'b', age: 25 },
    { name: 'c', age: 30 },
    { name: 'd', age: 25 }
  ];
  const original = structuredClone(people);
  const sorted = mergeSort(people, (left, right) => left.age - right.age);

  assert.deepEqual(sorted.map((person) => person.name), ['b', 'd', 'a', 'c']);
  assert.notEqual(sorted, people);
  assert.deepEqual(people, original);
});

test('mergeSort accepts objects and custom comparators', () => {
  const items = [
    { key: 1, order: 'first' },
    { key: 0, order: 'middle' },
    { key: 1, order: 'second' }
  ];

  const sorted = mergeSort(items, (left, right) => left.key - right.key);
  assert.deepEqual(sorted.map((item) => item.order), ['middle', 'first', 'second']);
});

test('mergeSort validates its inputs and comparator', () => {
  assert.throws(
    () => mergeSort({}, (left, right) => left - right),
    (error) => error instanceof DomainError && error.code === 'VALIDATION'
  );
  assert.throws(
    () => mergeSort([2, 1], null),
    (error) => error instanceof DomainError && error.code === 'VALIDATION'
  );
});
