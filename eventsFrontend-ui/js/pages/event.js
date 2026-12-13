import { el } from '../ui.js';
import { getEvent, createBooking, joinWaitlist, pay } from '../api.js';
import { formatEventDate } from '../eventDate.js';
import { getSession } from '../session.js';

export function formatCents(cents) {
  return `₦${(cents / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const root = document.querySelector('#event-root');
const eventId = new URLSearchParams(window.location.search).get('id');

function errorMessage(error) {
  return error.error?.message ?? error.message ?? 'Something went wrong.';
}

async function init() {
  if (!eventId) {
    root.replaceChildren(el('p', { className: 'error-message', text: 'Choose an event from the events page.' }));
    return;
  }

  root.replaceChildren(el('p', { className: 'loading', text: 'Loading event…' }));
  let event;
  try {
    event = await getEvent(eventId);
  } catch (error) {
    root.replaceChildren(el('p', { className: 'error-message', text: errorMessage(error) }));
    return;
  }

  document.title = `${event.title} | Ticketly`;
  let selectedTier = event.tiers.find((tier) => tier.seatsLeft > 0) ?? event.tiers[0];
  let booking = null;
  let holdSeconds = 10 * 60;
  let countdownId = null;

  const ticketArea = el('div', { className: 'ticket-area' });
  const checkoutArea = el('div', { className: 'checkout-area', hidden: true });
  const statusArea = el('div', { className: 'checkout-status' });
  const ticketStatusArea = el('div', {
  className: 'checkout-status',
  role: 'status',
  'aria-live': 'polite'
});

  function renderTickets() {
    const tierOptions = event.tiers.map((tier) => el('label', {
      className: `tier-row ${tier.seatsLeft === 0 ? 'is-sold-out' : ''}`
    }, [
      el('input', {
        type: 'radio', name: 'tier', value: tier.id,
        checked: selectedTier?.id === tier.id ? true : undefined,
        onChange: () => { selectedTier = tier; renderQuantity(); }
      }),
      el('span', { className: 'tier-copy' }, [
        el('strong', { text: tier.name }),
        el('small', { text: tier.seatsLeft === 0 ? 'Sold out' : `${tier.seatsLeft} seats left` })
      ]),
      el('strong', { className: 'tier-price', text: formatCents(tier.priceCents) })
    ]));

    ticketArea.replaceChildren(
      el('h2', { text: 'Choose tickets' }),
      el('fieldset', { className: 'tier-list' }, [el('legend', { text: 'Ticket tier' }), ...tierOptions]),
      el('div', { id: 'quantity-wrapper' }),
      ticketStatusArea,
      el('div', { className: 'ticket-action-row' }, [
        el('p', { id: 'ticket-total', className: 'ticket-total', text: 'Select a tier' }),
        el('button', { id: 'continue-button', className: 'button button-primary', type: 'button', text: 'Continue to checkout' })
      ])
    );

    renderQuantity();
  }

  function renderQuantity() {
    const wrapper = ticketArea.querySelector('#quantity-wrapper');
    const continueButton = ticketArea.querySelector('#continue-button');
    continueButton.textContent = selectedTier?.seatsLeft === 0 ? 'Join waitlist' : 'Continue to checkout';
    if (!selectedTier) {
      wrapper.replaceChildren();
      continueButton.disabled = true;
      return;
    }

    if (selectedTier.seatsLeft === 0) {
      const maximum = Math.min(10, selectedTier.capacity);
      const options = Array.from({ length: maximum }, (_, index) =>
        el('option', { value: String(index + 1), text: String(index + 1) })
      );
      const select = el('select', { id: 'quantity', name: 'quantity' }, options);
      wrapper.replaceChildren(
        el('p', { className: 'sold-message', text: 'Sold out — join the waitlist for a timed seat offer.' }),
        el('label', { className: 'quantity-field', htmlFor: 'quantity' }, [
          el('span', { text: 'Quantity' }), select
        ])
      );
      continueButton.disabled = false;
      select.addEventListener('change', updateTotal);
      updateTotal();
      function updateTotal() {
        ticketArea.querySelector('#ticket-total').textContent =
          `Waitlist quantity ${select.value} · ${formatCents(selectedTier.priceCents * Number(select.value))}`;
      }
      return;
    }

    const maximum = Math.min(10, selectedTier.seatsLeft);
    const options = Array.from({ length: maximum }, (_, index) =>
      el('option', { value: String(index + 1), text: String(index + 1) })
    );
    const select = el('select', { id: 'quantity', name: 'quantity' }, options);

    const label = el('label', { className: 'quantity-field', htmlFor: 'quantity' }, [
      el('span', { text: 'Quantity' }), select
    ]);

    wrapper.replaceChildren(label);
    continueButton.disabled = false;
    updateTotal();
    select.addEventListener('change', updateTotal);

    function updateTotal() {
      const quantity = Number(select.value);
      const total = ticketArea.querySelector('#ticket-total');
      total.textContent = `Total ${formatCents(selectedTier.priceCents * quantity)}`;
    }
  }

  renderTickets();

  ticketArea.querySelector('#continue-button').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const quantitySelect = ticketArea.querySelector('#quantity');
    if (!selectedTier || !quantitySelect) return;
    const session = getSession();
    if (!session) {
  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const signInUrl = `/login.html?returnTo=${encodeURIComponent(returnTo)}`;

  ticketStatusArea.replaceChildren(
    el('p', {
      text: 'Sign in or create an attendee account to continue with your booking.'
    }),
    el('a', {
      className: 'button button-primary',
      href: signInUrl,
      text: 'Sign in or create account'
    })
  );
  return;
}
    if (session.user.role !== 'attendee') {
      ticketStatusArea.replaceChildren(el('p', {
        className: 'error-message',
        text: 'An attendee account is required to book tickets or join a waitlist.'
      }));
      return;
    }
    button.disabled = true;
    button.textContent = 'Reserving…';
    statusArea.replaceChildren();
    ticketStatusArea.replaceChildren();

    try {
      if (selectedTier.seatsLeft === 0) {
        await joinWaitlist({
          eventId,
          tierId: selectedTier.id,
          quantity: Number(quantitySelect.value)
        });
        ticketStatusArea.replaceChildren(el('p', {
          className: 'success-message',
          text: 'You joined the waitlist. Any seat offer will appear on your My tickets page.'
        }));
        button.textContent = 'Joined waitlist';
        return;
      }
      booking = await createBooking({ eventId, tierId: selectedTier.id, quantity: Number(quantitySelect.value) });
      ticketArea.hidden = true;
      checkoutArea.hidden = false;
      renderCheckout();
    } catch (error) {
      if (selectedTier.seatsLeft === 0) {
        ticketStatusArea.replaceChildren(el('p', {
          className: 'error-message',
          text: errorMessage(error)
        }));
        button.disabled = false;
        button.textContent = 'Join waitlist';
        return;
      }
      statusArea.replaceChildren(el('p', { className: 'error-message', text: errorMessage(error) }));
      checkoutArea.hidden = false;
      checkoutArea.replaceChildren(el('h2', { text: 'Checkout' }), statusArea);
      button.disabled = false;
      button.textContent = selectedTier.seatsLeft === 0 ? 'Join waitlist' : 'Continue to checkout';
    }
  });

  function renderCheckout() {
    if (!booking) return;
    const countdown = el('span', { id: 'countdown', className: 'countdown', text: '10:00' });
    const paymentTokenInput = el('select', { id: 'payment-token', name: 'paymentToken' }, [
      el('option', { value: 'tok_success', text: 'Approved test payment' }),
      el('option', { value: 'tok_declined', text: 'Declined test payment' })
    ]);
    let idempotencyKey = crypto.randomUUID();
    const form = el('form', { className: 'payment-form' }, [
      el('div', { className: 'hold-banner' }, [
        el('span', { text: 'Seats held for' }), countdown
      ]),
      el('div', { className: 'order-summary' }, [
        el('div', [el('span', { text: 'Booking reference' }), el('strong', { text: booking.reference })]),
        el('div', [el('span', { text: 'Tickets' }), el('strong', { text: `${booking.quantity} × ${selectedTier.name}` })]),
        el('div', { className: 'summary-total' }, [el('span', { text: 'Total' }), el('strong', { text: formatCents(booking.totalCents) })])
      ]),
      el('div', { className: 'field' }, [
        el('label', { htmlFor: 'payment-token', text: 'Test payment result' }),
        paymentTokenInput
      ]),
      el('p', { className: 'form-help', text: 'This is a mock payment. No card details are collected.' }),
      el('button', { id: 'pay-button', className: 'button button-primary', type: 'submit', text: 'Pay with test token' })
    ]);

    paymentTokenInput.addEventListener('change', () => {
      idempotencyKey = crypto.randomUUID();
    });

    form.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      const payButton = form.querySelector('#pay-button');
      payButton.disabled = true;
      payButton.textContent = 'Processing…';
      paymentTokenInput.disabled = true;
      statusArea.replaceChildren();

      try {
        await pay(booking.reference, {
          paymentToken: paymentTokenInput.value,
          idempotencyKey
        });
        booking.status = 'paid';
        clearInterval(countdownId);
        statusArea.replaceChildren(el('div', { className: 'success-message' }, [
          el('strong', { text: 'Payment successful' }),
          el('p', { text: `Your tickets are confirmed. Reference: ${booking.reference}` })
        ]));
        payButton.textContent = 'Paid';
      } catch (error) {
        if (['PAYMENT_DECLINED', 'PAYMENT_IDEMPOTENCY_CONFLICT'].includes(error.error?.code)) {
          idempotencyKey = crypto.randomUUID();
        }
        statusArea.replaceChildren(el('p', {
          className: 'error-message',
          text: `${errorMessage(error)} You can choose a test payment and try again.`
        }));
        payButton.disabled = false;
        paymentTokenInput.disabled = false;
        payButton.textContent = 'Try payment again';
      }
    });

    checkoutArea.replaceChildren(
      el('h2', { text: 'Checkout' }),
      statusArea,
      form
    );

    function updateCountdown() {
      holdSeconds = Math.max(0, Math.ceil((new Date(booking.expiresAt).getTime() - Date.now()) / 1000));
      const minutes = Math.floor(holdSeconds / 60);
      const seconds = holdSeconds % 60;
      countdown.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
      if (holdSeconds <= 0) {
        clearInterval(countdownId);
        countdown.textContent = 'Expired';
        form.querySelector('#pay-button').disabled = true;
      }
    }
    updateCountdown();
    countdownId = setInterval(updateCountdown, 1000);
  }

  root.replaceChildren(
    el('a', { className: 'back-link', href: '/index.html', text: '← Back to events' }),
    el('section', { className: 'event-detail' }, [
      el('div', { className: `detail-art tone-${event.imageTone}` }, [el('span', { className: 'event-city', text: event.city })]),
      el('div', { className: 'detail-content' }, [
        el('p', {
          className: 'event-date',
          text: formatEventDate(event.date, { weekday: true, longMonth: true })
        }),
        el('h1', { text: event.title }),
        el('p', { className: 'detail-venue', text: event.venue }),
        el('p', { className: 'detail-description', text: event.description })
      ])
    ]),
    el('section', { className: 'booking-layout' }, [ticketArea, checkoutArea])
  );
}

init();
