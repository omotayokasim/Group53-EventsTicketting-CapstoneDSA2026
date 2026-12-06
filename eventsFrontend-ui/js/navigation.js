import { clearSession, getSession } from './session.js';
import { el } from './ui.js';

window.addEventListener('ticketly:session-expired', () => {
  if (window.location.pathname === '/login.html') return;
  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.assign(`/login.html?expired=1&returnTo=${encodeURIComponent(returnTo)}`);
});

const navigation = document.querySelector('[data-primary-navigation]');
const roleLabels = {
  attendee: 'Attendee',
  organizer: 'Organizer',
  staff: 'Staff'
};

if (navigation) {
  const session = getSession();
  const user = session?.user;
  const roleLabel = user ? roleLabels[user.role] : undefined;
  const links = [{ label: 'Browse events', href: '/index.html' }];

  if (roleLabel === 'Attendee') {
    links.push({ label: 'My tickets', href: '/tickets.html' });
  } else if (roleLabel === 'Organizer') {
    links.push({ label: 'Organizer dashboard', href: '/organizer.html' });
  } else if (roleLabel === 'Staff') {
    links.push({ label: 'Staff check-in', href: '/checkin.html' });
  } else {
    links.push({ label: 'Sign in', href: '/login.html' });
  }

  const currentPath = window.location.pathname === '/' ? '/index.html' : window.location.pathname;
  const items = links.map(({ label, href }) => el('a', {
    href,
    text: label,
    'aria-current': currentPath === href ? 'page' : undefined
  }));

  if (roleLabel) {
    items.push(el('span', {
      className: 'nav-account',
      text: `${user.name || user.email} · ${roleLabel}`,
      'aria-label': `Signed in as ${user.name || user.email} (${user.email}), ${roleLabel}`
    }));
    const logoutButton = el('button', {
      className: 'nav-logout',
      type: 'button',
      text: 'Log out'
    });
    logoutButton.addEventListener('click', () => {
      clearSession();
      window.location.assign('/index.html');
    });
    items.push(logoutButton);
  }

  navigation.replaceChildren(...items);
}
