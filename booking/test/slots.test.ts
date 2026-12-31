import { describe, expect, it } from "vitest";
import { findConflicts, isHoldActive, rangesConflict, slotTakenByBooking } from "../src/slots";

describe("slot overlap and buffer", () => {
  it("treats sessions closer than the buffer as overlapping", () => {
    expect(
      rangesConflict(
        "2027-01-10T14:00:00+08:00",
        "2027-01-10T16:00:00+08:00",
        "2027-01-10T16:30:00+08:00",
        "2027-01-10T18:30:00+08:00",
        60,
      ),
    ).toBe(true);
  });

  it("allows a slot that starts after the buffer", () => {
    expect(
      rangesConflict(
        "2027-01-10T14:00:00+08:00",
        "2027-01-10T16:00:00+08:00",
        "2027-01-10T17:00:00+08:00",
        "2027-01-10T19:00:00+08:00",
        60,
      ),
    ).toBe(false);
  });

  it("finds conflicts against open slots only", () => {
    const conflicts = findConflicts(
      { startsAt: "2027-01-10T15:00:00+08:00", endsAt: "2027-01-10T17:00:00+08:00" },
      [
        {
          id: "a",
          startsAt: "2027-01-10T14:00:00+08:00",
          endsAt: "2027-01-10T16:00:00+08:00",
          status: "open",
        },
        {
          id: "b",
          startsAt: "2027-01-10T15:00:00+08:00",
          endsAt: "2027-01-10T17:00:00+08:00",
          status: "closed",
        },
      ],
      60,
    );
    expect(conflicts.map((slot) => slot.id)).toEqual(["a"]);
  });
});

describe("hold timeout", () => {
  it("keeps a pending hold until it expires", () => {
    expect(isHoldActive("2027-01-01T00:15:00.000Z", "2027-01-01T00:10:00.000Z")).toBe(true);
    expect(isHoldActive("2027-01-01T00:15:00.000Z", "2027-01-01T00:15:00.000Z")).toBe(false);
  });

  it("releases the slot after the hold expires", () => {
    const booking = {
      status: "pending_payment",
      holdExpiresAt: "2027-01-01T00:15:00.000Z",
      slotId: "slot_1",
    };
    expect(slotTakenByBooking(booking, "slot_1", "2027-01-01T00:10:00.000Z")).toBe(true);
    expect(slotTakenByBooking(booking, "slot_1", "2027-01-01T00:16:00.000Z")).toBe(false);
  });
});
