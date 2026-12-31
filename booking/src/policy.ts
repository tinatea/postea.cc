export type CancelPolicy = {
  cancelFullRefundDays: number;
  rescheduleLimit: number;
  refundRatioBefore: number;
  refundRatioWithin: number;
};

export type PolicyDecision = {
  daysUntil: number;
  canCancel: boolean;
  canReschedule: boolean;
  refundRatio: number;
  refundAmount: number;
  reason: string;
};

export function taipeiDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export function daysBetweenTaipei(fromIso: string, toIso: string): number {
  const from = Date.parse(`${taipeiDate(fromIso)}T00:00:00+08:00`);
  const to = Date.parse(`${taipeiDate(toIso)}T00:00:00+08:00`);
  return Math.round((to - from) / 86_400_000);
}

export function evaluateChangePolicy(input: {
  nowIso: string;
  startsAt: string;
  amount: number;
  rescheduleCount: number;
  status: string;
  policy: CancelPolicy;
}): PolicyDecision {
  const daysUntil = daysBetweenTaipei(input.nowIso, input.startsAt);
  const active = input.status === "confirmed" || input.status === "rescheduled";
  if (!active) {
    return {
      daysUntil,
      canCancel: false,
      canReschedule: false,
      refundRatio: 0,
      refundAmount: 0,
      reason: "這筆預約目前不能改期或取消。",
    };
  }
  if (daysUntil >= input.policy.cancelFullRefundDays) {
    const refundRatio = input.policy.refundRatioBefore;
    return {
      daysUntil,
      canCancel: true,
      canReschedule: input.rescheduleCount < input.policy.rescheduleLimit,
      refundRatio,
      refundAmount: Math.round(input.amount * refundRatio),
      reason: `活動 ${input.policy.cancelFullRefundDays} 天前取消可退款。`,
    };
  }
  const canReschedule = input.rescheduleCount < input.policy.rescheduleLimit;
  return {
    daysUntil,
    canCancel: false,
    canReschedule,
    refundRatio: input.policy.refundRatioWithin,
    refundAmount: Math.round(input.amount * input.policy.refundRatioWithin),
    reason: canReschedule
      ? `活動前 ${input.policy.cancelFullRefundDays} 天內不能退款，可以改期一次。`
      : `活動前 ${input.policy.cancelFullRefundDays} 天內不能退款，改期次數已用完。`,
  };
}

export function quoteAmount(unitPrice: number, partySize: number): number {
  return unitPrice * partySize;
}
