import {
  acceptWaitlistOffer,
  cancelBooking,
  getCancellationQuote,
  getCurrentUser,
  listMyBookings,
  listMyWaitlistOffers
} from '../api.js';
import { clearSession } from '../session.js';
import { el } from '../ui.js';

const root = document.querySelector('#tickets-root');
let offerCountdownId = null;

function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

root.addEventListener('click', async (event) => {
  const cancelButton = event.target.closest('button[data-reference]');
  const acceptButton = event.target.closest('button[data-offer-id]');
  if (!cancelButton && !acceptButton) return;

  const button = cancelButton ?? acceptButton;
  if (button.disabled) return;
  button.disabled = true;

  try {
    if (cancelButton) {
      button.textContent = 'Checking refund…';
      const quote = await getCancellationQuote(button.dataset.reference);
      const confirmed = window.confirm(
        `Cancel this booking? Refund: ${formatCents(quote.refundCents)}.`
      );
      if (!confirmed) {
        button.disabled = false;
        button.textContent = 'Cancel booking';
        return;
      }
      button.textContent = 'Cancelling…';
      await cancelBooking(button.dataset.reference);
    } else {
      button.textContent = 'Accepting…';
      await acceptWaitlistOffer(button.dataset.offerId);
    }
    await render();
  } catch (error) {
    button.disabled = false;
    button.textContent = cancelButton ? 'Cancel booking' : 'Accept offer';
    root.prepend(el('p', { className: 'error-message', text: errorText(error) }));
  }
});

async function render() {
  if (offerCountdownId !== null) clearInterval(offerCountdownId);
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

    const [bookings, offers] = await Promise.all([
      listMyBookings(),
      listMyWaitlistOffers()
    ]);
    const cards = bookings.map((booking) => {
      const canCancel = ['pending', 'paid'].includes(booking.status);
      const details = [
        el('p', { className: 'eyebrow', text: booking.status.toUpperCase() }),
        el('h2', { text: booking.reference }),
        el('p', { className: 'booking-meta', text: `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'} · ${formatCents(booking.totalCents)}` })
      ];
      if (booking.status === 'refunded' || booking.refundCents > 0) {
        details.push(el('p', { className: 'booking-meta', text: `Refunded ${formatCents(booking.refundCents)}` }));
      }
      return el('article', { className: 'booking-row' }, [
        el('div', {}, details),
        canCancel
          ? el('button', { className: 'button button-dark', type: 'button', text: 'Cancel booking', dataset: { reference: booking.reference } })
          : el('span', { className: 'booking-state', text: booking.status })
      ]);
    });

    const offerCards = offers.map((offer) => el('article', {
      className: 'booking-row waitlist-offer',
      dataset: { offerId: offer.id }
    }, [
      el('div', {}, [
        el('p', { className: 'eyebrow', text: 'TICKET OFFER' }),
        el('h2', { text: `${offer.quantity} seat${offer.quantity === 1 ? '' : 's'} available` }),
        el('p', { className: 'booking-meta', text: `Tier ${offer.tierId} · Accept before ` }),
        el('strong', { className: 'countdown', dataset: { offerCountdown: offer.id } })
      ]),
      el('button', {
        className: 'button button-primary',
        type: 'button',
        text: 'Accept offer',
        dataset: { offerId: offer.id }
      })
    ]));

    const pageSections = [
      el('section', { className: 'page-heading' }, [
        el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
        el('h1', { text: 'My tickets' })
      ]),
      offers.length ? el('section', { className: 'booking-list' }, [
        el('h2', { text: 'Waitlist offers' }),
        ...offerCards
      ]) : undefined,
      bookings.length
        ? el('div', { className: 'booking-list' }, cards)
        : offers.length === 0
          ? el('p', { className: 'empty-state', text: 'You do not have any bookings yet.' })
          : undefined
    ].filter(Boolean);
    root.replaceChildren(...pageSections);

    if (offers.length) {
      const updateCountdowns = () => {
        for (const countdown of root.querySelectorAll('[data-offer-countdown]')) {
          const offer = offers.find((item) => item.id === countdown.dataset.offerCountdown);
          if (!offer) continue;
          const secondsLeft = Math.max(0, Math.ceil(
            (new Date(offer.offerExpiresAt).getTime() - Date.now()) / 1000
          ));
          countdown.textContent = secondsLeft > 0
            ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
            : 'Expired';
        }
      };
      updateCountdowns();
      offerCountdownId = setInterval(updateCountdowns, 1000);
    }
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
