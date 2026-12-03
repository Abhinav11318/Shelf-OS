// Fictional demo data only (PRD §6.2). Deterministic IDs so re-runs are idempotent.
// All people are invented and use @example.com addresses.

export const LIBRARIAN_ID = '00000000-0000-4000-8000-000000000001';
export const MEMBER_ASHA_ID = '00000000-0000-4000-8000-000000000101';
export const MEMBER_BEN_ID = '00000000-0000-4000-8000-000000000102';
export const MEMBER_CHLOE_ID = '00000000-0000-4000-8000-000000000103';

export const PROFILES = [
  { id: LIBRARIAN_ID, display_name: 'Lena Librarian', email: 'librarian@example.com', role: 'librarian' },
  { id: MEMBER_ASHA_ID, display_name: 'Asha Member', email: 'asha@example.com', role: 'member' },
  { id: MEMBER_BEN_ID, display_name: 'Ben Member', email: 'ben@example.com', role: 'member' },
  { id: MEMBER_CHLOE_ID, display_name: 'Chloe Member', email: 'chloe@example.com', role: 'member' }
] as const;

const b = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

export const BOOKS = [
  { id: b(1), title: 'The Lantern Keeper', author: 'Mira Okafor', category: 'Fiction', total_copies: 3, shelf_location: 'F-OKA', published_year: 2019,
    description: 'A lighthouse keeper discovers letters hidden in the walls of her tower.' },
  { id: b(2), title: 'Orchard of Small Hours', author: 'Tomas Reyes', category: 'Fiction', total_copies: 2, shelf_location: 'F-REY', published_year: 2021,
    description: 'Three generations tend an orchard through drought and reunion.' },
  { id: b(3), title: 'Field Notes on Quiet Rivers', author: 'Hana Sato', category: 'Nature', total_copies: 1, shelf_location: 'N-SAT', published_year: 2017,
    description: 'Essays from a year spent walking slow rivers.' },
  { id: b(4), title: 'Practical Patterns for Tiny Gardens', author: 'Owen Blake', category: 'Home & Garden', total_copies: 2, shelf_location: 'H-BLA', published_year: 2020,
    description: 'Planting plans for balconies, windowsills and shared yards.' },
  { id: b(5), title: 'The Cartographer’s Daughter', author: 'Ines Duarte', category: 'Historical Fiction', total_copies: 1, shelf_location: 'F-DUA', published_year: 2016,
    description: 'A mapmaker’s apprentice charts a coastline that keeps changing.' },
  { id: b(6), title: 'Numbers in the Kitchen', author: 'Priya Natarajan', category: 'Science', total_copies: 4, shelf_location: 'S-NAT', published_year: 2022,
    description: 'Everyday mathematics hiding in recipes, ratios and oven timers.' },
  { id: b(7), title: 'A Short Atlas of Clouds', author: 'Felix Morgan', category: 'Science', total_copies: 1, shelf_location: 'S-MOR', published_year: 2018,
    description: 'An illustrated guide to reading the sky.' },
  { id: b(8), title: 'The Night Market Mystery', author: 'Kofi Mensah', category: 'Mystery', total_copies: 2, shelf_location: 'M-MEN', published_year: 2023,
    description: 'A food-stall owner investigates a disappearance among the lanterns.' },
  { id: b(9), title: 'Letters to a Young Woodworker', author: 'Greta Lind', category: 'Crafts', total_copies: 1, shelf_location: 'C-LIN', published_year: 2015,
    description: 'Advice on tools, patience and learning from mistakes.' },
  { id: b(10), title: 'Paper Boats and Other Voyages', author: 'Samir Haddad', category: 'Children', total_copies: 3, shelf_location: 'J-HAD', published_year: 2020,
    description: 'Picture-book adventures for curious readers.' },
  { id: b(11), title: 'Notes from the Hillside Library', author: 'Ruth Abara', category: 'Memoir', total_copies: 1, shelf_location: 'B-ABA', published_year: 2014,
    description: 'A volunteer librarian’s memoir of a small community collection.' },
  { id: b(12), title: 'Weekend Bread', author: 'Lucas Ferreira', category: 'Cooking', total_copies: 2, shelf_location: 'K-FER', published_year: 2021,
    description: 'Slow-rise loaves that fit around a busy week.' }
] as const;

export const BOOK_IDS = BOOKS.map((x) => x.id);

const l = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
const op = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;

/**
 * Loans relative to seed time (days ago). Due is always borrowed + 14 days.
 * - Asha: one active, one OVERDUE (borrowed 20 days ago), one returned.
 * - Ben: one active on the last single copy of "Field Notes on Quiet Rivers".
 * - Chloe: none, so a fresh member flow can be demonstrated.
 */
export const LOANS = [
  { id: l(1), member_id: MEMBER_ASHA_ID, book_id: b(1), borrowed_days_ago: 3, returned_days_ago: null, operation_id: op(1) },
  { id: l(2), member_id: MEMBER_ASHA_ID, book_id: b(8), borrowed_days_ago: 20, returned_days_ago: null, operation_id: op(2) },
  { id: l(3), member_id: MEMBER_ASHA_ID, book_id: b(6), borrowed_days_ago: 30, returned_days_ago: 18, operation_id: op(3) },
  { id: l(4), member_id: MEMBER_BEN_ID, book_id: b(3), borrowed_days_ago: 5, returned_days_ago: null, operation_id: op(4) },
  { id: l(5), member_id: MEMBER_BEN_ID, book_id: b(12), borrowed_days_ago: 40, returned_days_ago: 30, operation_id: op(5) }
] as const;
