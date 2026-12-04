export async function charge({ decline = false } = {}) {
  if (typeof decline !== 'boolean') {
    throw new TypeError('decline must be a boolean.');
  }

  return decline
    ? Object.freeze({ status: 'declined' })
    : Object.freeze({ status: 'succeeded' });
}
