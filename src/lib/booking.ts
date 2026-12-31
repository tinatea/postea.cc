export function bookingApiUrl(): string {
  return (import.meta.env.PUBLIC_BOOKING_API_URL || '').replace(/\/$/, '');
}
