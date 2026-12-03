import { DomainError } from './errors.js';

export function mergeSort(items, compare) {
  if (!Array.isArray(items)) {
    throw new DomainError('Items must be an array.', 'VALIDATION');
  }
  const comparator = typeof compare === 'undefined'
    ? (left, right) => {
        if (left < right) return -1;
        if (left > right) return 1;
        return 0;
      }
    : compare;

  if (typeof comparator !== 'function') {
    throw new DomainError('A comparison function is required.', 'VALIDATION');
  }

  const source = items.slice();

  function sortRange(start, end) {
    if (end - start < 2) {
      return source.slice(start, end);
    }

    const middle = Math.floor((start + end) / 2);
    const left = sortRange(start, middle);
    const right = sortRange(middle, end);
    const merged = [];
    let leftIndex = 0;
    let rightIndex = 0;

    while (leftIndex < left.length && rightIndex < right.length) {
      const order = comparator(left[leftIndex], right[rightIndex]);

      if (typeof order !== 'number' || !Number.isFinite(order)) {
        throw new DomainError('The comparison function must return a finite number.', 'VALIDATION');
      }

      if (order <= 0) {
        merged.push(left[leftIndex]);
        leftIndex += 1;
      } else {
        merged.push(right[rightIndex]);
        rightIndex += 1;
      }
    }

    return merged.concat(left.slice(leftIndex), right.slice(rightIndex));
  }

  return sortRange(0, source.length);
}
