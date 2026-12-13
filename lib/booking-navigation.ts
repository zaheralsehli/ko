// Restore appointment shortcuts for all roles with this single switch.
export const showBookingNavigation = false;
const bookingLinks = new Set(["/schedule", "/schedule/online", "/dashboard/online-bookings", "/book"]);
export function visibleNavigation(path: string) {
  return showBookingNavigation || !bookingLinks.has(path);
}
