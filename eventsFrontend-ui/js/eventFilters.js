import { parseNairaToCents } from './money.js';

export function readEventSearchCriteria(formData) {
  const maxPriceValue = formData.get('maxPriceNaira');
  const maxPriceCents = maxPriceValue === '' || maxPriceValue === null
    ? undefined
    : parseNairaToCents(maxPriceValue);
  if (maxPriceValue !== '' && maxPriceValue !== null && maxPriceCents === null) {
    throw new Error('Maximum price must be a non-negative Naira amount with no more than two decimal places.');
  }

  return {
    q: formData.get('q')?.trim() ?? '',
    city: formData.get('city') ?? '',
    from: formData.get('from') || undefined,
    to: formData.get('to') || undefined,
    maxPriceCents,
    onlyAvailable: formData.get('onlyAvailable') === 'true',
    sortBy: formData.get('sortBy') ?? 'date'
  };
}
