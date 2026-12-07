CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer', 'staff'))
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  organizer_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  city TEXT NOT NULL CHECK (length(trim(city)) > 0),
  venue TEXT NOT NULL CHECK (length(trim(venue)) > 0),
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  CHECK ((status = 'draft' AND published = 0) OR (status = 'published' AND published = 1)),
  FOREIGN KEY (organizer_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ticket_tiers (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  sold INTEGER NOT NULL DEFAULT 0 CHECK (sold >= 0 AND sold <= capacity),
  UNIQUE (id, event_id),
  UNIQUE (event_id, name),
  FOREIGN KEY (event_id) REFERENCES events(id)
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
  created_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z',
  expires_at TEXT,
  refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0),
  cancel_reason TEXT CHECK (cancel_reason IN ('attendee', 'expired') OR cancel_reason IS NULL),
  checked_in_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (event_id) REFERENCES events(id),
  FOREIGN KEY (tier_id, event_id) REFERENCES ticket_tiers(id, event_id)
);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'offered', 'accepted', 'expired')),
  created_at TEXT NOT NULL,
  offer_expires_at TEXT,
  booking_reference TEXT,
  FOREIGN KEY (event_id) REFERENCES events(id),
  FOREIGN KEY (tier_id, event_id) REFERENCES ticket_tiers(id, event_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (booking_reference) REFERENCES bookings(reference)
);

CREATE UNIQUE INDEX IF NOT EXISTS waitlist_active_user_tier
  ON waitlist_entries (tier_id, user_id)
  WHERE status IN ('waiting', 'offered');
CREATE INDEX IF NOT EXISTS waitlist_tier_order
  ON waitlist_entries (tier_id, status, created_at);
CREATE INDEX IF NOT EXISTS waitlist_expiring_offers
  ON waitlist_entries (status, offer_expires_at);
