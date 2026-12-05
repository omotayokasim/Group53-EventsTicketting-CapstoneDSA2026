import { addTier, createEvent, getCurrentUser, publishEvent } from '../api.js';
import { el } from '../ui.js';

const root = document.querySelector('#organizer-root');
let currentEvent;
let tiers = [];

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

function field(labelText, input) {
  const label = el('label', { className: 'field' }, [el('span', { text: labelText }), input]);
  return label;
}

async function init() {
  root.replaceChildren(el('p', { className: 'loading', text: 'Loading organizer workspace…' }));
  try {
    const user = await getCurrentUser();
    if (user.role !== 'organizer') {
      throw new Error('This account does not have organizer access.');
    }
    renderDashboard(user);
  } catch (error) {
    root.replaceChildren(
      el('h1', { text: 'Organizer dashboard' }),
      el('p', { className: 'error-message', text: errorText(error) }),
      el('a', { className: 'button button-primary inline-button', href: '/login.html', text: 'Sign in as an organizer' })
    );
  }
}

function renderDashboard(user) {
  const feedback = el('p', { className: 'form-status', role: 'status', 'aria-live': 'polite' });
  const eventForm = el('form', { className: 'stacked-form' }, [
    field('Event title', el('input', { name: 'title', required: true })),
    field('City', el('input', { name: 'city', required: true })),
    field('Venue', el('input', { name: 'venue', required: true })),
    field('Date', el('input', { name: 'date', type: 'date', required: true })),
    el('button', { className: 'button button-primary', type: 'submit', text: 'Create event' })
  ]);

  const tierSection = el('section', { className: 'form-section', hidden: true });
  const tierList = el('ul', { className: 'tier-summary-list' });
  const tierForm = el('form', { className: 'stacked-form' }, [
    field('Tier name', el('input', { name: 'name', required: true })),
    field('Price in cents', el('input', { name: 'priceCents', type: 'number', min: '0', step: '1', required: true })),
    field('Capacity', el('input', { name: 'capacity', type: 'number', min: '1', step: '1', required: true })),
    el('button', { className: 'button button-dark', type: 'submit', text: 'Add ticket tier' })
  ]);
  const publishButton = el('button', { className: 'button button-primary', type: 'button', text: 'Publish event', disabled: true });

  tierSection.append(
    el('h2', { text: 'Add ticket tiers' }),
    tierForm,
    tierList,
    publishButton
  );

  eventForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = eventForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Creating…';
    feedback.className = 'form-status';
    feedback.textContent = 'Creating event…';
    try {
      currentEvent = await createEvent(Object.fromEntries(new FormData(eventForm)));
      tiers = [];
      tierList.replaceChildren();
      tierSection.hidden = false;
      feedback.className = 'form-status success-message';
      feedback.textContent = `Draft created: ${currentEvent.title}`;
      eventForm.hidden = true;
    } catch (error) {
      feedback.className = 'form-status error-message';
      feedback.textContent = errorText(error);
      button.disabled = false;
      button.textContent = 'Create event';
    }
  });

  tierForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = tierForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Adding…';
    try {
      const input = Object.fromEntries(new FormData(tierForm));
      input.priceCents = Number(input.priceCents);
      input.capacity = Number(input.capacity);
      const tier = await addTier(currentEvent.id, input);
      tiers.push(tier);
      tierList.append(el('li', { text: `${tier.name} · ${tier.priceCents.toLocaleString()} cents · ${tier.capacity} tickets` }));
      publishButton.disabled = false;
      tierForm.reset();
      feedback.className = 'form-status success-message';
      feedback.textContent = 'Ticket tier added.';
    } catch (error) {
      feedback.className = 'form-status error-message';
      feedback.textContent = errorText(error);
    } finally {
      button.disabled = false;
      button.textContent = 'Add ticket tier';
    }
  });

  publishButton.addEventListener('click', async () => {
    publishButton.disabled = true;
    publishButton.textContent = 'Publishing…';
    try {
      await publishEvent(currentEvent.id);
      feedback.className = 'form-status success-message';
      feedback.textContent = `${currentEvent.title} is now published.`;
      tierForm.hidden = true;
      publishButton.textContent = 'Published';
    } catch (error) {
      feedback.className = 'form-status error-message';
      feedback.textContent = errorText(error);
      publishButton.disabled = false;
      publishButton.textContent = 'Publish event';
    }
  });

  root.replaceChildren(
    el('section', { className: 'page-heading' }, [
      el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
      el('h1', { text: 'Organizer dashboard' })
    ]),
    feedback,
    el('section', { className: 'form-section organizer-section' }, [el('h2', { text: 'Create an event' }), eventForm]),
    tierSection
  );
}

init();