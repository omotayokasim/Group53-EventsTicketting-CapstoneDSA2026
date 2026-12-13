import {
  acceptWaitlistOffer,
  cancelBooking,
  getCancellationQuote,
  getCurrentUser,
  listMyBookings,
  listMyWaitlistOffers
} from '../api.js';
import { clearSession } from '../session.js';
import { qrcode } from '../qr.js';
import { el } from '../ui.js';

const root = document.querySelector('#tickets-root');
let offerCountdownId = null;

function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

function errorText(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

function ticketQr(ticketToken, reference) {
  const qr = qrcode(0, 'M');
  qr.addData(ticketToken);
  qr.make();

  const canvas = document.createElement('canvas');
  const size = 512;
  const quietZone = 4;
  const moduleCount = qr.getModuleCount();
  const scale = size / (moduleCount + quietZone * 2);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot render ticket QR codes.');

  canvas.width = size;
  canvas.height = size;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `QR code for ticket ${reference}`);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.fillStyle = '#111111';
  for (let row = 0; row < moduleCount; row += 1) {
    for (let column = 0; column < moduleCount; column += 1) {
      if (!qr.isDark(row, column)) continue;
      const left = Math.floor((column + quietZone) * scale);
      const top = Math.floor((row + quietZone) * scale);
      const right = Math.ceil((column + quietZone + 1) * scale);
      const bottom = Math.ceil((row + quietZone + 1) * scale);
      context.fillRect(left, top, right - left, bottom - top);
    }
  }
  return canvas;
}

function showTicketQr(canvas, reference) {
  const dialog = el('dialog', {
    className: 'ticket-qr-dialog',
    'aria-label': `Ticket QR code for ${reference}`
  }, [
    el('h2', { text: `Ticket QR code · ${reference}` }),
    el('img', {
      src: canvas.toDataURL('image/png'),
      alt: `QR code for ticket ${reference}`
    }),
    el('button', {
      className: 'button button-dark',
      type: 'button',
      text: 'Close'
    })
  ]);

  const closeButton = dialog.querySelector('button');
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });

  document.body.append(dialog);
  dialog.showModal();
  closeButton.focus();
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
  el('h2', { text: booking.eventTitle }),
  el('p', { className: 'booking-meta', text: booking.eventVenue }),
  el('p', { className: 'booking-meta', text: `Booking reference ${booking.reference}` }),
  el('p', { className: 'booking-meta', text: `${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'} · ${formatCents(booking.totalCents)}` })
];
      if (booking.status === 'refunded' || booking.refundCents > 0) {
        details.push(el('p', { className: 'booking-meta', text: `Refunded ${formatCents(booking.refundCents)}` }));
      }
      if (booking.status === 'paid') {
        if (typeof booking.ticketToken !== 'string' || booking.ticketToken.length === 0) {
          throw new Error(`Ticket code is missing for booking ${booking.reference}.`);
        }
        const canvas = ticketQr(booking.ticketToken, booking.reference);
const downloadLink = el('a', {
  className: 'button button-dark',
  href: canvas.toDataURL('image/png'),
  download: `ticket-${booking.reference}.png`,
  text: 'Download QR'
});

details.push(el('div', { className: 'ticket-qr' }, [
  canvas,
  el('div', { className: 'ticket-qr-actions' }, [
    el('button', {
      className: 'button button-primary',
      type: 'button',
      text: 'View full-size QR',
      onClick: () => showTicketQr(canvas, booking.reference)
    }),
    downloadLink
  ]),
  el('p', {
    className: 'form-help',
    text: 'Show this QR code to staff at the event.'
  })
]));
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
