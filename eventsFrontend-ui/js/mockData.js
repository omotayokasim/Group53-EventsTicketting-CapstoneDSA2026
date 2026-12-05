export const mockEvents = [
  {
    id: 'lagos-tech-2026', title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Civic Centre',
    date: '2026-12-12T18:00:00.000Z', published: true,
    description: 'An evening of product demos, engineering talks, and networking with Lagos builders.',
    imageTone: 'coral',
    tiers: [
      { id: 'lagos-general', eventId: 'lagos-tech-2026', name: 'General', priceCents: 125000, capacity: 120, sold: 118 },
      { id: 'lagos-vip', eventId: 'lagos-tech-2026', name: 'VIP', priceCents: 250000, capacity: 40, sold: 12 }
    ]
  },
  {
    id: 'abuja-jazz-2026', title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Millennium Park Pavilion',
    date: '2026-12-18T20:00:00.000Z', published: true,
    description: 'A warm outdoor night of live jazz, dinner, and performances from leading Nigerian artists.',
    imageTone: 'violet',
    tiers: [
      { id: 'jazz-standard', eventId: 'abuja-jazz-2026', name: 'Standard', priceCents: 180000, capacity: 80, sold: 30 },
      { id: 'jazz-table', eventId: 'abuja-jazz-2026', name: 'Table for four', priceCents: 650000, capacity: 20, sold: 20 }
    ]
  },
  {
    id: 'portharcourt-food-2027', title: 'Port Harcourt Food Festival', city: 'Port Harcourt', venue: 'Port Harcourt Waterfront',
    date: '2027-01-16T13:00:00.000Z', published: true,
    description: 'Taste signature dishes from the region and meet the chefs redefining Nigerian cuisine.',
    imageTone: 'gold',
    tiers: [
      { id: 'food-day', eventId: 'portharcourt-food-2027', name: 'Festival Day Pass', priceCents: 75000, capacity: 300, sold: 90 }
    ]
  },
  {
    id: 'ibadan-art-2027', title: 'Ibadan Contemporary Art Fair', city: 'Ibadan', venue: 'The Heritage Hall',
    date: '2027-02-06T11:00:00.000Z', published: true,
    description: 'Explore installations and emerging artists from across West Africa.',
    imageTone: 'teal',
    tiers: [
      { id: 'art-general', eventId: 'ibadan-art-2027', name: 'Gallery Entry', priceCents: 50000, capacity: 150, sold: 40 }
    ]
  },
  {
    id: 'enugu-comedy-2027', title: 'Enugu Comedy Live', city: 'Enugu', venue: 'The Grand Arena',
    date: '2027-03-03T19:30:00.000Z', published: true,
    description: 'The funniest names in comedy take the stage for one unforgettable night.',
    imageTone: 'blue',
    tiers: [
      { id: 'comedy-general', eventId: 'enugu-comedy-2027', name: 'General', priceCents: 90000, capacity: 200, sold: 200 }
    ]
  }
];
