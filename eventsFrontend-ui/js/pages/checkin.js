import { checkInTicket, getCurrentUser, listEvents } from '../api.js';
import { clearSession } from '../session.js';
import { el } from '../ui.js';

const root = document.querySelector('#checkin-root');

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

function renderError(message, linkToLogin = false) {
  root.replaceChildren(
    el('section', { className: 'page-heading' }, [
      el('p', { className: 'eyebrow', text: 'STAFF ACCESS' }),
      el('h1', { text: 'Ticket check-in' }),
      el('p', { className: 'error-message', text: message }),
      linkToLogin
        ? el('a', { className: 'button button-primary inline-button', href: '/login.html', text: 'Sign in' })
        : undefined
    ])
  );
}

async function initialize() {
  root.replaceChildren(el('p', { className: 'loading', text: 'Loading check-in…' }));
  try {
    const user = await getCurrentUser();
    if (user.role !== 'staff') {
      renderError('This account does not have staff access.');
      return;
    }

    const events = await listEvents();
    const eventSelect = el('select', {
      id: 'checkin-event',
      name: 'eventId',
      required: true
    }, [
      el('option', { value: '', selected: true, disabled: true, text: 'Select an event' }),
      ...events.map((event) => el('option', {
        value: event.id,
        text: `${event.title} — ${event.city} (${event.date})`
      }))
    ]);
    const codeInput = el('input', {
      id: 'ticket-code',
      name: 'code',
      type: 'text',
      autocomplete: 'off',
      required: true,
      placeholder: 'Paste the ticket code'
    });
    const status = el('p', { className: 'form-status', role: 'status', 'aria-live': 'polite' });
    const submit = el('button', {
      className: 'button button-primary',
      type: 'submit',
      text: 'Check in'
    });
    const form = el('form', { className: 'stacked-form' }, [
      el('label', { className: 'field', htmlFor: 'checkin-event' }, [
        el('span', { text: 'Event' }),
        eventSelect
      ]),
      el('label', { className: 'field', htmlFor: 'ticket-code' }, [
        el('span', { text: 'Ticket code' }),
        codeInput
      ]),
      el('p', { className: 'form-help', text: 'Paste the signed code from the attendee’s ticket.' }),
      status,
      submit
    ]);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      status.className = 'form-status';
      status.textContent = 'Checking ticket…';
      try {
        const result = await checkInTicket({
          eventId: eventSelect.value,
          code: codeInput.value.trim()
        });
        status.className = 'form-status success-message';
        status.textContent = `Admit ${result.reference}. Checked in at ${result.checkedInAt}.`;
        codeInput.value = '';
      } catch (error) {
        const firstUsedAt = error.error?.checkedInAt;
        status.className = 'form-status error-message';
        status.textContent = firstUsedAt
          ? `This ticket was already used at ${firstUsedAt}.`
          : errorText(error);
      } finally {
        submit.disabled = false;
      }
    });

    root.replaceChildren(
      el('section', { className: 'page-heading' }, [
        el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
        el('h1', { text: 'Ticket check-in' }),
        el('p', { className: 'form-help', text: 'Choose the event and paste a ticket code to verify admission.' })
      ]),
      form
    );
    if (events.length === 0) {
      status.className = 'form-status error-message';
      status.textContent = 'There are no published events to check in.';
      submit.disabled = true;
    }
  } catch (error) {
    if (error.error?.code === 'UNAUTHENTICATED') {
      clearSession();
      renderError(errorText(error), true);
      return;
    }
    renderError(errorText(error));
  }
}

initialize();
