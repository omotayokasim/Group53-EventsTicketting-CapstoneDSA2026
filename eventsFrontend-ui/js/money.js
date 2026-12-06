export function parseNairaToCents(value) {
  const text = String(value).trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) {
    return null;
  }

  const [naira, fraction = ''] = text.replace(/,/g, '').split('.');
  const cents = Number(naira) * 100 + Number(fraction.padEnd(2, '0') || '0');
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatCentsForInput(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError('Price must be a non-negative whole number of cents.');
  }

  const naira = Math.floor(cents / 100);
  const kobo = cents % 100;
  return kobo === 0 ? String(naira) : `${naira}.${String(kobo).padStart(2, '0')}`;
}
