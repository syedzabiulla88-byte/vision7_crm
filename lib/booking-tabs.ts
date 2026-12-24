// Bookings page tabs: All, Padel, one per football pitch, and Other (gym, swim, events ...).
// Built from the facility list, so a new pitch or court gets its tab without a code change.

export interface TabFacility {
  id: string;
  name: string;
  category?: string;
}

export interface BookingTab {
  /** "ALL", "OTHER" or a facility id. */
  value: string;
  label: string;
}

export const TAB_ALL = "ALL";
export const TAB_OTHER = "OTHER";

const isCourtOrPitch = (f: TabFacility) => f.category === "padel" || f.category === "pitch";

export function buildBookingTabs(facilities: TabFacility[]): BookingTab[] {
  const padel = facilities.filter((f) => f.category === "padel").sort((a, b) => a.name.localeCompare(b.name));
  const pitches = facilities.filter((f) => f.category === "pitch").sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const hasOther = facilities.some((f) => !isCourtOrPitch(f));
  return [
    { value: TAB_ALL, label: "All" },
    ...padel.map((f) => ({ value: f.id, label: f.name })),
    ...pitches.map((f) => ({ value: f.id, label: f.name })),
    ...(hasOther ? [{ value: TAB_OTHER, label: "Other" }] : []),
  ];
}

/** True when a booking belongs to the selected tab (only "Other" needs a client-side check; a facility id is filtered by the server). */
export function inTab(tab: string, booking: { facility?: { category?: string } | null }): boolean {
  if (tab !== TAB_OTHER) return true;
  const c = booking.facility?.category;
  return c !== "padel" && c !== "pitch";
}

export type PaymentFilter = "ALL" | "PAID" | "AWAITING" | "UNPAID";

export const PAYMENT_FILTERS: { value: PaymentFilter; label: string }[] = [
  { value: "ALL", label: "All payments" },
  { value: "PAID", label: "Paid" },
  { value: "AWAITING", label: "Awaiting payment" },
  { value: "UNPAID", label: "Unpaid" },
];

/** Staff-made bookings have no invoice (NONE); they count as unpaid for the filter. */
export function matchesPayment(filter: PaymentFilter, paymentStatus?: string | null): boolean {
  if (filter === "ALL") return true;
  const s = paymentStatus && paymentStatus !== "NONE" ? paymentStatus : "UNPAID";
  return filter === "UNPAID" ? s === "UNPAID" || s === "REFUNDED" : s === filter;
}
