import { checkInTicket, getCurrentUser, listEvents } from '../api.js';
import { clearSession } from '../session.js';
import { formatEventDate } from '../eventDate.js';
import { el } from '../ui.js';
import { createCameraQrScanner, supportsCameraQrScanning } from '../cameraQrScanner.js';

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

function cameraErrorText(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return 'Camera access was denied or blocked. Allow camera access, or paste the ticket code instead.';
  }
  if (error?.name === 'NotFoundError') {
    return 'No camera was found. Paste the ticket code instead.';
  }
  return `Camera scanning failed: ${error?.message ?? 'unknown camera error'}. You can paste the ticket code instead.`;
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
        text: `${event.title} — ${event.city} (${formatEventDate(event.date)})`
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
    const video = el('video', {
      className: 'camera-preview',
      autoplay: '',
      playsinline: '',
      muted: '',
      'aria-label': 'Live camera preview for scanning a ticket QR code'
    });
    video.hidden = true;
    video.muted = true;
    video.playsInline = true;

    const cameraStatus = el('p', {
      className: 'form-help',
      role: 'status',
      'aria-live': 'polite'
    });
    const startCamera = el('button', {
      className: 'button button-dark',
      type: 'button',
      text: 'Start camera'
    });
    const stopCameraButton = el('button', {
      className: 'button button-dark',
      type: 'button',
      text: 'Stop camera',
      disabled: true
    });
    const cameraControls = el('section', { className: 'camera-scanner' }, [
      el('h2', { text: 'Scan with camera' }),
      video,
      el('div', { className: 'camera-actions' }, [startCamera, stopCameraButton]),
      cameraStatus
    ]);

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
      el('p', { className: 'form-help', text: 'Scan the QR code with your camera or paste its signed ticket code.' }),
      cameraControls,
      status,
      submit
    ]);

    let checkingIn = false;
    let cameraStarting = false;
    const cameraSupported = supportsCameraQrScanning(window);

    function updateCameraButtons() {
      startCamera.disabled = !cameraSupported ||
        !eventSelect.value ||
        cameraStarting ||
        checkingIn ||
        scanner.scanning;
      stopCameraButton.disabled = !scanner.scanning;
    }

    const scanner = createCameraQrScanner({
      video,
      onCode(code) {
        video.hidden = true;
        cameraStatus.className = 'form-help';
        cameraStatus.textContent = 'QR code detected. Verifying ticket…';
        codeInput.value = code;
        updateCameraButtons();
        void submitTicket(code, true);
      },
      onError(error) {
        video.hidden = true;
        cameraStatus.className = 'form-status error-message';
        cameraStatus.textContent = cameraErrorText(error);
        updateCameraButtons();
      }
    });

    async function submitTicket(code, fromCamera = false) {
      if (checkingIn) return;
      if (!eventSelect.value) {
        status.className = 'form-status error-message';
        status.textContent = 'Select an event before checking in a ticket.';
        eventSelect.focus();
        return;
      }
      if (typeof code !== 'string' || code.trim().length === 0) {
        status.className = 'form-status error-message';
        status.textContent = 'Enter or scan a ticket code.';
        codeInput.focus();
        return;
      }

      scanner.stop();
      video.hidden = true;
      checkingIn = true;
      updateCameraButtons();
      submit.disabled = true;
      status.className = 'form-status';
      status.textContent = 'Checking ticket…';
      try {
        const result = await checkInTicket({
          eventId: eventSelect.value,
          code: code.trim()
        });
        status.className = 'form-status success-message';
        status.textContent = `Admit ${result.reference}. Checked in at ${result.checkedInAt}.`;
        codeInput.value = '';
        if (fromCamera) {
          cameraStatus.className = 'form-help';
          cameraStatus.textContent = 'Camera stopped after scan. Start it again to scan another ticket or paste a code.';
        }
      } catch (error) {
        const firstUsedAt = error.error?.checkedInAt;
        status.className = 'form-status error-message';
        status.textContent = firstUsedAt
          ? `This ticket was already used at ${firstUsedAt}.`
          : errorText(error);
        if (fromCamera) {
          cameraStatus.className = 'form-help';
          cameraStatus.textContent = 'Camera stopped after scan. Review the result above, start the camera again, or paste a code.';
        }
      } finally {
        checkingIn = false;
        submit.disabled = events.length === 0;
        updateCameraButtons();
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submitTicket(codeInput.value.trim());
    });

    eventSelect.addEventListener('change', updateCameraButtons);
    startCamera.addEventListener('click', async () => {
      if (!eventSelect.value) {
        cameraStatus.className = 'form-status error-message';
        cameraStatus.textContent = 'Select an event before starting the camera.';
        eventSelect.focus();
        return;
      }

      cameraStarting = true;
      video.hidden = false;
      cameraStatus.className = 'form-help';
      cameraStatus.textContent = 'Requesting camera access…';
      updateCameraButtons();
      try {
        const started = await scanner.start();
        if (started) {
          cameraStatus.textContent = 'Camera active. Hold the ticket QR code in view.';
        }
      } catch (error) {
        video.hidden = true;
        cameraStatus.className = 'form-status error-message';
        cameraStatus.textContent = cameraErrorText(error);
      } finally {
        cameraStarting = false;
        video.hidden = !scanner.scanning;
        updateCameraButtons();
      }
    });

    stopCameraButton.addEventListener('click', () => {
      scanner.stop();
      video.hidden = true;
      cameraStatus.className = 'form-help';
      cameraStatus.textContent = 'Camera stopped. You can start it again or paste a ticket code.';
      updateCameraButtons();
    });

    window.addEventListener('pagehide', () => scanner.stop(), { once: true });

    if (!window.isSecureContext) {
      cameraStatus.textContent = 'Camera access requires HTTPS or localhost. You can still paste a ticket code.';
    } else if (!cameraSupported) {
      cameraStatus.textContent = 'This browser does not support camera QR scanning. You can still paste a ticket code.';
    } else {
      cameraStatus.textContent = 'Camera scanning requires permission. Paste a ticket code if scanning is unavailable.';
    }

    root.replaceChildren(
      el('section', { className: 'page-heading' }, [
        el('p', { className: 'eyebrow', text: `SIGNED IN AS ${user.email}` }),
        el('h1', { text: 'Ticket check-in' }),
        el('p', { className: 'form-help', text: 'Choose the event, then scan its ticket QR code or paste the signed code.' })
      ]),
      form
    );
    if (events.length === 0) {
      status.className = 'form-status error-message';
      status.textContent = 'There are no published events to check in.';
      submit.disabled = true;
    }
    updateCameraButtons();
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
