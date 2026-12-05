import { cancelBooking, getCurrentUser, listMyBookings } from '../api.js';
import { clearSession } from '../session.js';
import { el } from '../ui.js';

const root = document.querySelector('#tickets-root');

root.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-reference]');
  if (!button || button.disabled) return;
  button.disabled = true;
  button.textContent = 'Cancelling…';
  try {
    await cancelBooking(button.dataset.reference);
    await render();
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Cancel booking';
    root.prepend(el('p', { className: 'error-message', text: errorText(error) }));
  }
});

function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

async function render() {
  root.replaceChildren(el('p', { className: 'loading', text: 'Loading your tickets…' }));
  try {
    const user = await getCurrentUser();
    if (user.role !== 'attendee') {
      root.replaceChildren(
        el('h1', { text: 'My tickets' }),
        el('p', { className: 'error-message', text: 'This account does not have attendee access.' })
      );
      return;
    }

    const bookings = await listMyBookings();
    const cards = bookings.map((booking) => {
      const card = el('article', { className: 'booking-row' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow', text: booking.status.toUpperCase() }),
          el('h2', { text: booking.reference }),
          el('p', { className: 'booking-meta', text: `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'} · ${formatCents(booking.totalCents)}` })
        ]),
        booking.status === 'pending'
          ? el('button', { className: 'button button-dark', type: 'button', text: 'Cancel booking', dataset: { reference: booking.reference } })
          : el('span', { className: 'booking-state', text: booking.status })
      ]);
      return card;
    });

    root.replaceChildren(
      el('section', { className: 'page-heading' }, [
        el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
        el('h1', { text: 'My tickets' })
      ]),
      bookings.length ? el('div', { className: 'booking-list' }, cards) : el('p', { className: 'empty-state', text: 'You do not have any bookings yet.' })
    );

  } catch (error) {
    if (error.error?.code === 'UNAUTHENTICATED') clearSession();
    root.replaceChildren(
      el('h1', { text: 'My tickets' }),
      el('p', { className: 'error-message', text: errorText(error) }),
      el('a', { className: 'button button-primary inline-button', href: '/login.html', text: 'Sign in' })
    );
  }
}

render();