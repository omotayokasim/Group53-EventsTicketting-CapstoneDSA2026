import { el } from '../ui.js';
import { listEvents } from '../api.js';

export function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

const eventsRoot = document.querySelector('#events');
const resultCount = document.querySelector('#result-count');
const form = document.querySelector('#filters');

function formatDate(iso) {
  return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

function createCard(event) {
  const cheapest = event.tiers.length ? Math.min(...event.tiers.map((tier) => tier.priceCents)) : null;
  const available = event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);

  const card = el('article', { className: 'event-card' }, [
    el('a', { className: `event-art tone-${event.imageTone}`, href: `/event.html?id=${encodeURIComponent(event.id)}`, 'aria-label': `View ${event.title}` }, [
      el('span', { className: 'event-city', text: event.city })
    ]),
    el('div', { className: 'event-card-body' }, [
      el('p', { className: 'event-date', text: formatDate(event.date) }),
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

async function render() {
  const formData = new FormData(form);
  const criteria = {
    q: formData.get('q')?.trim() ?? '',
    city: formData.get('city') ?? '',
    maxPriceCents: formData.get('maxPriceCents') || undefined,
    sortBy: formData.get('sortBy') ?? 'date'
  };

  eventsRoot.replaceChildren(el('p', { className: 'loading', text: 'Loading events…' }));
  try {
    const events = await listEvents(criteria);
    eventsRoot.replaceChildren(...events.map(createCard));
    resultCount.textContent = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
  } catch (error) {
    const message = error.error?.message ?? error.message;
    eventsRoot.replaceChildren(el('p', { className: 'error-message', text: message }));
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  render();
});

render();
