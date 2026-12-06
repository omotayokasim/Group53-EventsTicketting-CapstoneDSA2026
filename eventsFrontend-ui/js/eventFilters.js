export function readEventSearchCriteria(formData) {
  const maxPriceValue = formData.get('maxPriceCents');
  return {
    q: formData.get('q')?.trim() ?? '',
    city: formData.get('city') ?? '',
    from: formData.get('from') || undefined,
    to: formData.get('to') || undefined,
    maxPriceCents: maxPriceValue === '' || maxPriceValue === null
      ? undefined
      : Number(maxPriceValue),
    onlyAvailable: formData.get('onlyAvailable') === 'true',
    sortBy: formData.get('sortBy') ?? 'date'
  };
}
