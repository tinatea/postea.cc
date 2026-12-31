import { describe, expect, it } from "vitest";
import { evaluateChangePolicy } from "../src/policy";

const policy = {
  cancelFullRefundDays: 7,
  rescheduleLimit: 1,
  refundRatioBefore: 1,
  refundRatioWithin: 0,
};

describe("cancel and reschedule rules", () => {
  it("allows a full refund seven days before the session", () => {
    const decision = evaluateChangePolicy({
      nowIso: "2027-01-01T10:00:00+08:00",
      startsAt: "2027-01-10T14:00:00+08:00",
      amount: 2000,
      rescheduleCount: 0,
      status: "confirmed",
      policy,
    });
    expect(decision.canCancel).toBe(true);
    expect(decision.refundAmount).toBe(2000);
    expect(decision.canReschedule).toBe(true);
  });

  it("blocks refunds inside seven days and allows one reschedule", () => {
    const decision = evaluateChangePolicy({
      nowIso: "2027-01-05T10:00:00+08:00",
      startsAt: "2027-01-10T14:00:00+08:00",
      amount: 2000,
      rescheduleCount: 0,
      status: "confirmed",
      policy,
    });
    expect(decision.canCancel).toBe(false);
    expect(decision.refundAmount).toBe(0);
    expect(decision.canReschedule).toBe(true);
  });

  it("blocks a second reschedule", () => {
    const decision = evaluateChangePolicy({
      nowIso: "2027-01-05T10:00:00+08:00",
      startsAt: "2027-01-10T14:00:00+08:00",
      amount: 2000,
      rescheduleCount: 1,
      status: "rescheduled",
      policy,
    });
    expect(decision.canReschedule).toBe(false);
  });
});
