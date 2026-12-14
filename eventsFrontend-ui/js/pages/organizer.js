import {
  addTier,
  createEvent,
  getCurrentUser,
  listOrganizerEventBookings,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent,
  updateEvent,
  updateTier
} from '../api.js';
import { formatCentsForInput, parseNairaToCents } from '../money.js';
import { eventDateTimeForInput, eventDateToApiValue, formatEventDate } from '../eventDate.js';
import { el } from '../ui.js';

const root = document.querySelector('#organizer-root');
const eventId = new URLSearchParams(window.location.search).get('id');

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

function field(labelText, input) {
  return el('label', { className: 'field' }, [el('span', { text: labelText }), input]);
}

function setFeedback(feedback, message, className = 'form-status') {
  feedback.className = className;
  feedback.textContent = message;
  feedback.hidden = !message;
}

function feedbackElement(target) {
  return el('p', {
    className: 'form-status',
    role: 'status',
    'aria-live': 'polite',
    dataset: { feedbackTarget: target },
    hidden: true
  });
}

function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

function tierInputFromForm(form) {
  const values = Object.fromEntries(new FormData(form));
  const priceCents = parseNairaToCents(values.priceNaira);
  if (priceCents === null) {
    throw new Error('Enter a non-negative Naira amount with no more than two decimal places (for example, 2,500.50).');
  }
  return {
    name: values.name,
    priceCents,
    capacity: Number(values.capacity)
  };
}

function eventInputFromForm(form) {
  const values = Object.fromEntries(new FormData(form));
  return {
    title: values.title,
    city: values.city,
    venue: values.venue,
    date: eventDateToApiValue(values.date, values.time)
  };
}

async function init() {
  root.replaceChildren(el('p', { className: 'loading', text: 'Loading organizer workspace…' }));
  try {
    const user = await getCurrentUser();
    if (user.role !== 'organizer') {
      throw new Error('This account does not have organizer access.');
    }
    await renderDashboard(user);
  } catch (error) {
    root.replaceChildren(
      el('h1', { text: 'Organizer dashboard' }),
      el('p', { className: 'error-message', text: errorText(error) }),
      el('a', { className: 'button button-primary inline-button', href: '/login.html', text: 'Sign in as an organizer' })
    );
  }
}

async function renderDashboard(user) {
  const eventList = el('div', { className: 'organizer-events' });
  const createFeedback = feedbackElement('create-event');
  const createForm = el('form', { className: 'stacked-form organizer-create-form' }, [
    field('Event title', el('input', { name: 'title', required: true })),
    field('City', el('input', { name: 'city', required: true })),
    field('Venue', el('input', { name: 'venue', required: true })),
    field('Date', el('input', { name: 'date', type: 'date', required: true })),
    field('Start time (Africa/Lagos, optional)', el('input', {
      name: 'time',
      type: 'time',
      step: '60'
    })),
    el('button', { className: 'button button-primary', type: 'submit', text: 'Create event' }),
    createFeedback
  ]);

  async function loadEvents(notification) {
    eventList.replaceChildren(el('p', { className: 'loading', text: 'Loading your events…' }));
    try {
      const events = await listOrganizerEvents();
const eventsToRender = eventId
  ? events.filter((event) => event.id === eventId)
  : events;
const cards = eventsToRender.map((event) => (
  eventId ? renderOwnedEvent(event) : renderEventSummary(event)
));
eventList.replaceChildren(...(cards.length
  ? cards
  : [el('p', {
    className: 'empty-state',
    text: eventId
      ? 'This event was not found or is not available to your account.'
      : 'You have not created any events yet.'
  })]));
      if (notification) {
        const card = cards.find((item) => item.dataset.eventId === notification.eventId);
        const target = Array.from(card?.querySelectorAll('[data-feedback-target]') ?? [])
          .find((item) => item.dataset.feedbackTarget === notification.target);
        if (target) {
          setFeedback(target, notification.message, 'form-status success-message');
        }
      }
    } catch (error) {
      eventList.replaceChildren(el('p', { className: 'error-message', text: errorText(error) }));
    }
  }

  function renderTierEditor(event, tier) {
    const feedbackTarget = `tier-edit-${tier.id}`;
    const feedback = feedbackElement(feedbackTarget);
    const form = el('form', { className: 'stacked-form organizer-tier-form' }, [
      field('Tier name', el('input', { name: 'name', value: tier.name, required: true })),
      field('Price (₦)', el('input', {
        name: 'priceNaira',
        type: 'text',
        inputmode: 'decimal',
        placeholder: 'e.g. 2,500.50',
        value: formatCentsForInput(tier.priceCents),
        required: true
      })),
      field('Capacity', el('input', {
        name: 'capacity',
        type: 'number',
        min: Math.max(1, tier.sold),
        step: '1',
        value: tier.capacity,
        required: true
      })),
      el('p', {
        className: 'form-help organizer-tier-inventory',
        text: `Capacity: ${tier.capacity} · ${tier.sold} reserved · ${tier.seatsLeft} available`
      }),
      el('button', { className: 'button button-dark', type: 'submit', text: 'Save tier' }),
      feedback
    ]);

    form.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Saving…';
      setFeedback(feedback, 'Saving ticket tier…');
      try {
        await updateTier(event.id, tier.id, tierInputFromForm(form));
        await loadEvents({
          eventId: event.id,
          target: feedbackTarget,
          message: `Updated the ${tier.name} ticket tier.`
        });
      } catch (error) {
        setFeedback(feedback, errorText(error), 'form-status error-message');
        button.disabled = false;
        button.textContent = 'Save tier';
      }
    });

    return el('article', { className: 'organizer-tier' }, [form]);
  }

  function renderBookings(event, bookingsContainer, button) {
    button.addEventListener('click', async () => {
      if (!bookingsContainer.hidden) {
        bookingsContainer.hidden = true;
        button.textContent = 'View bookings';
        return;
      }
      bookingsContainer.hidden = false;
      button.textContent = 'Hide bookings';
      if (bookingsContainer.dataset.loaded === 'true') return;

      bookingsContainer.replaceChildren(el('p', { className: 'loading', text: 'Loading bookings…' }));
      try {
        const bookings = await listOrganizerEventBookings(event.id);
        bookingsContainer.dataset.loaded = 'true';
        bookingsContainer.replaceChildren(...(bookings.length
          ? bookings.map((booking) => el('article', { className: 'organizer-booking' }, [
            el('p', {
              className: 'organizer-booking-attendee',
              text: `${booking.attendeeName ?? 'Attendee'} · ${booking.attendeeEmail ?? 'Email unavailable'}`
            }),
            el('p', {
              className: 'booking-meta',
              text: `${booking.tierName ?? 'Ticket tier'} · ${booking.quantity} ticket(s) · ${formatCents(booking.totalCents)}`
            }),
            el('p', {
              className: 'booking-meta',
              text: `Reference ${booking.reference} · ${booking.status}${booking.checkedInAt ? ` · checked in ${booking.checkedInAt}` : ''}`
            })
          ]))
          : [el('p', { className: 'empty-state', text: 'There are no bookings for this event yet.' })]));
      } catch (error) {
        bookingsContainer.replaceChildren(el('p', { className: 'error-message', text: errorText(error) }));
      }
    });
  }

  function renderEventSummary(event) {
  return el('section', {
    className: 'organizer-event-card',
    dataset: { eventId: event.id }
  }, [
    el('header', { className: 'organizer-event-header' }, [
      el('div', {}, [
        el('p', { className: 'eyebrow', text: event.status }),
        el('h2', { text: event.title }),
        el('p', {
          className: 'booking-meta',
          text: `${event.city} · ${event.venue} · ${formatEventDate(event.date)}`
        })
      ]),
      el('div', { className: 'organizer-actions' }, [
        el('a', {
          className: 'button button-primary',
          href: `/organizer-event.html?id=${encodeURIComponent(event.id)}`,
          text: 'Manage event'
        }),
        el('a', {
          className: 'text-link',
          href: `/event.html?id=${encodeURIComponent(event.id)}`,
          text: event.published ? 'View listing' : 'Preview draft'
        })
      ])
    ])
  ]);
}
  
  function renderOwnedEvent(event) {
    const dateTimeValues = eventDateTimeForInput(event.date);
    const eventFeedbackTarget = 'event-edit';
    const eventFeedback = feedbackElement(eventFeedbackTarget);
    const eventForm = el('form', { className: 'stacked-form organizer-event-form' }, [
      field('Event title', el('input', { name: 'title', value: event.title, required: true })),
      field('City', el('input', { name: 'city', value: event.city, required: true })),
      field('Venue', el('input', { name: 'venue', value: event.venue, required: true })),
      field('Date', el('input', {
        name: 'date',
        type: 'date',
        value: dateTimeValues.date,
        required: true
      })),
      field('Start time (Africa/Lagos, optional)', el('input', {
        name: 'time',
        type: 'time',
        step: '60',
        value: dateTimeValues.time
      })),
      el('button', { className: 'button button-dark', type: 'submit', text: 'Save event details' }),
      eventFeedback
    ]);

    eventForm.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      const button = eventForm.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Saving…';
      setFeedback(eventFeedback, 'Saving event details…');
      try {
        await updateEvent(event.id, eventInputFromForm(eventForm));
        await loadEvents({
          eventId: event.id,
          target: eventFeedbackTarget,
          message: `Updated “${event.title}”.`
        });
      } catch (error) {
        setFeedback(eventFeedback, errorText(error), 'form-status error-message');
        button.disabled = false;
        button.textContent = 'Save event details';
      }
    });

    const newTierFeedback = feedbackElement('tier-add');
    const newTierForm = el('form', { className: 'stacked-form organizer-tier-form' }, [
      field('New tier name', el('input', { name: 'name', required: true })),
      field('Price (₦)', el('input', {
        name: 'priceNaira',
        type: 'text',
        inputmode: 'decimal',
        placeholder: 'e.g. 2,500.50',
        required: true
      })),
      field('Capacity', el('input', { name: 'capacity', type: 'number', min: '1', step: '1', required: true })),
      el('button', { className: 'button button-primary', type: 'submit', text: 'Add ticket tier' }),
      newTierFeedback
    ]);

    newTierForm.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      const button = newTierForm.querySelector('button[type="submit"]');
      button.disabled = true;
      button.textContent = 'Adding…';
      setFeedback(newTierFeedback, 'Adding ticket tier…');
      try {
        await addTier(event.id, tierInputFromForm(newTierForm));
        await loadEvents({
          eventId: event.id,
          target: 'tier-add',
          message: 'Ticket tier added.'
        });
      } catch (error) {
        setFeedback(newTierFeedback, errorText(error), 'form-status error-message');
        button.disabled = false;
        button.textContent = 'Add ticket tier';
      }
    });

    const bookingButton = el('button', {
      className: 'button button-dark',
      type: 'button',
      text: 'View bookings'
    });
    const bookingsContainer = el('div', {
      className: 'organizer-booking-list',
      hidden: true
    });
    renderBookings(event, bookingsContainer, bookingButton);

    const statusFeedbackTarget = 'event-status';
    const statusFeedback = feedbackElement(statusFeedbackTarget);
    const showTierPublishHint = !event.published && event.tiers.length === 0;
    const tierPublishHintId = `tier-publish-hint-${event.id}`;
    const statusButton = el('button', {
      className: 'button button-primary',
      type: 'button',
      text: event.published ? 'Unpublish event' : 'Publish event',
      ...(showTierPublishHint ? { disabled: true, 'aria-describedby': tierPublishHintId } : {})
    });
    statusButton.addEventListener('click', async () => {
      statusButton.disabled = true;
      statusButton.textContent = event.published ? 'Unpublishing…' : 'Publishing…';
      setFeedback(statusFeedback, event.published ? 'Unpublishing event…' : 'Publishing event…');
      try {
        let message;
        if (event.published) {
          await unpublishEvent(event.id);
          message = `“${event.title}” is now a draft. Existing bookings are unchanged.`;
        } else {
          await publishEvent(event.id);
          message = `“${event.title}” is now published.`;
        }
        await loadEvents({
          eventId: event.id,
          target: statusFeedbackTarget,
          message
        });
      } catch (error) {
        setFeedback(statusFeedback, errorText(error), 'form-status error-message');
        statusButton.disabled = false;
        statusButton.textContent = event.published ? 'Unpublish event' : 'Publish event';
      }
    });

    return el('section', { className: 'organizer-event-card', dataset: { eventId: event.id } }, [
      el('header', { className: 'organizer-event-header' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow', text: event.status }),
          el('h2', { text: event.title }),
          el('p', { className: 'booking-meta', text: `${event.city} · ${event.venue} · ${formatEventDate(event.date)}` })
        ]),
        el('a', {
          className: 'text-link',
          href: `/event.html?id=${encodeURIComponent(event.id)}`,
          text: event.published ? 'View listing' : 'Preview draft'
        })
      ]),
      event.published
        ? el('p', {
          className: 'form-help',
          text: 'Edits to published event details appear on the public listing immediately. Existing booking totals remain unchanged.'
        })
        : null,
      el('h3', { text: 'Edit event details' }),
      eventForm,
      el('h3', { text: 'Ticket tiers' }),
      showTierPublishHint
        ? el('p', {
          className: 'form-help',
          id: tierPublishHintId,
          text: 'Add at least one ticket tier before publishing this event.'
        })
        : null,
      el('div', { className: 'organizer-tier-list' }, event.tiers.map((tier) => renderTierEditor(event, tier))),
      newTierForm,
      el('div', { className: 'organizer-actions' }, [statusButton, bookingButton]),
      statusFeedback,
      bookingsContainer
    ]);
  }

  createForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const button = createForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Creating…';
    setFeedback(createFeedback, 'Creating event…');
    try {
      const created = await createEvent(eventInputFromForm(createForm));
      createForm.reset();
      await loadEvents();
      setFeedback(createFeedback, `Draft created: ${created.title}`, 'form-status success-message');
    } catch (error) {
      setFeedback(createFeedback, errorText(error), 'form-status error-message');
    } finally {
      button.disabled = false;
      button.textContent = 'Create event';
    }
  });

  const heading = el('section', { className: 'page-heading' }, [
  el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
  el('h1', { text: eventId ? 'Manage event' : 'Organizer dashboard' })
]);

const pageContent = eventId
  ? [
      el('a', {
        className: 'text-link',
        href: '/organizer.html',
        text: 'Back to dashboard'
      }),
      el('section', { className: 'organizer-owned-events' }, [eventList])
    ]
  : [
      el('section', { className: 'form-section organizer-section' }, [
        el('h2', { text: 'Create an event' }),
        createForm
      ]),
      el('section', { className: 'organizer-owned-events' }, [
        el('h2', { text: 'My events' }),
        eventList
      ])
    ];

root.replaceChildren(heading, ...pageContent);
  await loadEvents();
}

init();
