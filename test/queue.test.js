import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../src/domain/errors.js';
import { Queue } from '../src/domain/waitlistQueue.js';

test('Queue returns items first in, first out', () => {
  const queue = new Queue();
  queue.enqueue('a');
  queue.enqueue('b');
  queue.enqueue('c');

  assert.equal(queue.dequeue(), 'a');
  assert.equal(queue.dequeue(), 'b');
  assert.equal(queue.dequeue(), 'c');
});

test('Queue tracks size and peeks without removing', () => {
  const queue = new Queue();
  assert.equal(queue.size, 0);
  assert.equal(queue.peek(), undefined);

  queue.enqueue(1);
  queue.enqueue(2);
  assert.equal(queue.size, 2);
  assert.equal(queue.peek(), 1);
  assert.equal(queue.size, 2);
});

test('Queue returns undefined when empty and works again after emptying', () => {
  const queue = new Queue();
  assert.equal(queue.dequeue(), undefined);

  queue.enqueue('x');
  assert.equal(queue.dequeue(), 'x');
  assert.equal(queue.dequeue(), undefined);

  queue.enqueue('y');
  assert.equal(queue.peek(), 'y');
  assert.equal(queue.dequeue(), 'y');
  assert.equal(queue.size, 0);
});

test('Queue rejects null and undefined values', () => {
  const queue = new Queue();

  for (const value of [null, undefined]) {
    assert.throws(
      () => queue.enqueue(value),
      (error) => error instanceof DomainError && error.code === 'VALIDATION'
    );
  }
});
