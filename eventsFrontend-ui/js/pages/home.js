import { el } from '../ui.js';
import { listEventPage } from '../api.js';
import { readEventSearchCriteria } from '../eventFilters.js';
import { formatEventDate } from '../eventDate.js';

const PAGE_SIZE = 20;

export function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

const eventsRoot = document.querySelector('#events');
const resultCount = document.querySelector('#result-count');
const form = document.querySelector('#filters');
const resetFiltersButton = document.querySelector('#reset-filters');
const loadMoreButton = document.querySelector('#load-more');
let currentCriteria = {};
let loadedCount = 0;
let totalCount = 0;
let requestSequence = 0;

function createCard(event) {
  const cheapest = event.tiers.length ? Math.min(...event.tiers.map((tier) => tier.priceCents)) : null;
  const available = event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);

  const card = el('article', { className: 'event-card' }, [
    el('a', { className: `event-art tone-${event.imageTone}`, href: `/event.html?id=${encodeURIComponent(event.id)}`, 'aria-label': `View ${event.title}` }, [
      el('span', { className: 'event-city', text: event.city })
    ]),
    el('div', { className: 'event-card-body' }, [
      el('p', { className: 'event-date', text: formatEventDate(event.date) }),
      el('h3', { text: event.title }),
      el('p', { className: 'event-venue', text: event.venue }),
      el('div', { className: 'event-card-footer' }, [
        el('p', { className: 'price', children: cheapest === null ? 'No tickets' : ['From ', el('strong', { text: formatCents(cheapest) })] }),
        available > 0
          ? el('a', { className: 'text-link', href: `/event.html?id=${encodeURIComponent(event.id)}`, text: 'View event →' })
          : el('span', { className: 'sold-label', text: 'Sold out' })
      ])
    ])
  ]);
  return card;
}

async function render({ reset = false } = {}) {
  if (reset) {
    loadedCount = 0;
    totalCount = 0;
    loadMoreButton.hidden = true;
    eventsRoot.replaceChildren(el('p', { className: 'loading', text: 'Loading events…' }));
  }
  const sequence = ++requestSequence;
  loadMoreButton.disabled = true;
  if (!reset) loadMoreButton.textContent = 'Loading…';

  try {
    if (reset) currentCriteria = readEventSearchCriteria(new FormData(form));
    const page = await listEventPage({
      ...currentCriteria,
      limit: PAGE_SIZE,
      offset: loadedCount
    });
    if (sequence !== requestSequence) return;
    const cards = page.events.map(createCard);
    if (reset) eventsRoot.replaceChildren(...cards);
    else eventsRoot.append(...cards);
    loadedCount += page.events.length;
    totalCount = page.total;
    resultCount.textContent = `Showing ${Math.min(loadedCount, totalCount)} of ${totalCount} ${totalCount === 1 ? 'event' : 'events'}`;
    loadMoreButton.hidden = loadedCount >= totalCount;
  } catch (error) {
    if (sequence !== requestSequence) return;
    const message = error.error?.message ?? error.message;
    if (reset) {
      eventsRoot.replaceChildren(el('p', { className: 'error-message', text: message }));
      resultCount.textContent = '';
    }
    else eventsRoot.append(el('p', { className: 'error-message', text: message }));
    loadMoreButton.hidden = true;
    if (!reset) resultCount.textContent = `Showing ${loadedCount} of ${totalCount} events`;
  } finally {
    if (sequence === requestSequence) {
      loadMoreButton.disabled = false;
      loadMoreButton.textContent = 'Load more events';
    }
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  render({ reset: true });
});

resetFiltersButton.addEventListener('click', () => {
  form.reset();
  render({ reset: true });
});
loadMoreButton.addEventListener('click', () => render());

render({ reset: true });
