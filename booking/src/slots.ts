export type SlotWindow = {
  id?: string;
  startsAt: string;
  endsAt: string;
  status?: string;
};

export function parseTime(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`無法解析時間：${iso}`);
  return ms;
}

export function addMinutes(iso: string, minutes: number): string {
  return new Date(parseTime(iso) + minutes * 60_000).toISOString();
}

/** Occupied range includes the session plus the buffer after it. */
export function occupiedUntil(endsAt: string, bufferMinutes: number): number {
  return parseTime(endsAt) + bufferMinutes * 60_000;
}

export function rangesConflict(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
  bufferMinutes: number,
): boolean {
  const a0 = parseTime(aStart);
  const a1 = occupiedUntil(aEnd, bufferMinutes);
  const b0 = parseTime(bStart);
  const b1 = occupiedUntil(bEnd, bufferMinutes);
  return a0 < b1 && b0 < a1;
}

export function findConflicts(
  candidate: SlotWindow,
  existing: SlotWindow[],
  bufferMinutes: number,
  ignoreId?: string,
): SlotWindow[] {
  return existing.filter((slot) => {
    if (ignoreId && slot.id === ignoreId) return false;
    if (slot.status === "closed") return false;
    return rangesConflict(candidate.startsAt, candidate.endsAt, slot.startsAt, slot.endsAt, bufferMinutes);
  });
}

export function computeEnd(startsAt: string, durationMinutes: number): string {
  return addMinutes(startsAt, durationMinutes);
}

export function isHoldActive(holdExpiresAt: string | null | undefined, nowIso: string): boolean {
  if (!holdExpiresAt) return false;
  return parseTime(holdExpiresAt) > parseTime(nowIso);
}

export function slotTakenByBooking(
  booking: { status: string; holdExpiresAt: string | null; slotId: string | null },
  slotId: string,
  nowIso: string,
): boolean {
  if (booking.slotId !== slotId) return false;
  if (booking.status === "confirmed" || booking.status === "rescheduled" || booking.status === "completed") {
    return true;
  }
  if (booking.status === "pending_payment") return isHoldActive(booking.holdExpiresAt, nowIso);
  return false;
}
