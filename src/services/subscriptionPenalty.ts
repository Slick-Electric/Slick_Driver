import { DriverSubscriptionInfo } from '../protocol/types';

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function localYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmdLocal(ymd: string): Date {
  const parts = (ymd || '').slice(0, 10).split('-');
  const y = Number(parts[0]) || new Date().getFullYear();
  const m = Number(parts[1]) || 1;
  const d = Number(parts[2]) || 1;
  return new Date(y, m - 1, d);
}

export function addDaysYmd(ymd: string, days: number): string {
  const dt = parseYmdLocal(ymd);
  dt.setDate(dt.getDate() + days);
  return localYmd(dt);
}

function computeGraceEndsIso(cycleEndDate: string, gracePeriodHours: number): string {
  const endDt = parseYmdLocal(cycleEndDate);
  endDt.setHours(23, 59, 59, 999);
  const graceMs = Math.max(0, Number(gracePeriodHours || 0)) * 3600000;
  return new Date(endDt.getTime() + graceMs).toISOString();
}

/**
 * Generates the next full billing cycle immediately after a cycle is Paid/Waived,
 * so drivers can view next week's dates and make advance payments.
 */
export function buildNextBillingCycle(
  prevSub: DriverSubscriptionInfo | null | undefined,
  now: Date = new Date()
): DriverSubscriptionInfo | null {
  if (!prevSub || !prevSub.cycleEndDate) return null;

  const totalDays = Math.max(
    1,
    Number(prevSub.cycleTotalDays || (prevSub.frequency === 'daily' ? 1 : prevSub.frequency === 'weekly' ? 7 : 30))
  );
  const nextStart = addDaysYmd(prevSub.cycleEndDate, 1);
  let nextEnd = nextStart;
  let nextTotalDays = totalDays;

  if (prevSub.frequency === 'daily') {
    nextEnd = nextStart;
    nextTotalDays = 1;
  } else if (prevSub.frequency === 'weekly') {
    nextTotalDays = totalDays;
    nextEnd = addDaysYmd(nextStart, nextTotalDays - 1);
  } else if (prevSub.frequency === 'monthly') {
    const sDt = parseYmdLocal(nextStart);
    const eDt = new Date(sDt.getFullYear(), sDt.getMonth() + 1, sDt.getDate() - 1);
    nextEnd = localYmd(eDt);
    nextTotalDays = Math.max(1, Math.round((eDt.getTime() - sDt.getTime()) / 86400000) + 1);
  } else {
    nextTotalDays = totalDays;
    nextEnd = addDaysYmd(nextStart, nextTotalDays - 1);
  }

  const prevActiveDays = Math.max(1, Number(prevSub.activeDays || nextTotalDays));
  const fullBase =
    prevSub.isProrated && prevActiveDays < nextTotalDays
      ? round2((Number(prevSub.baseAmountInr || 0) / prevActiveDays) * nextTotalDays)
      : round2(Number(prevSub.baseAmountInr || 0));
  const gstEnabled = Boolean(prevSub.gstEnabled);
  const gstPercent = gstEnabled ? Number(prevSub.gstPercent || 0) : 0;
  const gstAmount = gstEnabled ? round2((fullBase * gstPercent) / 100) : 0;
  const totalAmount = round2(fullBase + gstAmount);
  const gracePeriodHours = Math.max(0, Number(prevSub.gracePeriodHours || 0));
  const graceEndsAt = computeGraceEndsIso(nextEnd, gracePeriodHours);

  const nextSub: DriverSubscriptionInfo = {
    ...prevSub,
    cycleStartDate: nextStart,
    cycleEndDate: nextEnd,
    activeDays: nextTotalDays,
    cycleTotalDays: nextTotalDays,
    isProrated: false,
    baseAmountInr: fullBase,
    gstEnabled,
    gstPercent,
    gstAmountInr: gstAmount,
    totalAmountInr: totalAmount,
    gracePeriodHours,
    graceEndsAt,
    penaltyAmountInr: 0,
    finalPayableInr: totalAmount,
    paymentStatus: 'Pending',
    paymentMethod: undefined,
    transactionRef: undefined,
    paidAt: undefined,
    updatedAt: now.toISOString(),
  };

  return refreshSubscriptionPenalty(nextSub, now);
}

function formatReadableShortDate(ymd?: string): string {
  if (!ymd) return '—';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function resolveGraceEndsMs(sub: DriverSubscriptionInfo): number {
  if (sub.graceEndsAt) {
    const parsed = new Date(sub.graceEndsAt).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (sub.cycleEndDate) {
    const parts = sub.cycleEndDate.slice(0, 10).split('-');
    if (parts.length === 3) {
      const endDt = new Date(
        Number(parts[0]),
        Number(parts[1]) - 1,
        Number(parts[2]),
        23,
        59,
        59,
        999
      );
      if (!Number.isNaN(endDt.getTime())) {
        const graceMs = Math.max(0, Number(sub.gracePeriodHours || 0)) * 3600000;
        return endDt.getTime() + graceMs;
      }
    }
  }
  return NaN;
}

/**
 * Mirrors slick-admin's refreshSubscriptionPenalty() / computePenaltyAmount().
 * For a Sun→Sat weekly cycle with 24h grace period, grace ends Sunday 23:59:59.999
 * local time, so overdue status and late penalty apply starting Monday 00:00:00.
 */
export function refreshSubscriptionPenalty(
  sub: DriverSubscriptionInfo | null | undefined,
  now: Date = new Date()
): DriverSubscriptionInfo | null {
  if (!sub) return null;
  const totalBeforePenalty = round2(sub.totalAmountInr);
  if (sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived') {
    return {
      ...sub,
      totalAmountInr: totalBeforePenalty,
      penaltyAmountInr: 0,
      finalPayableInr: totalBeforePenalty,
    };
  }

  const graceMs = resolveGraceEndsMs(sub);
  const nowMs = now.getTime();
  if (Number.isNaN(graceMs) || nowMs <= graceMs) {
    return {
      ...sub,
      totalAmountInr: totalBeforePenalty,
      paymentStatus:
        sub.paymentStatus === 'Overdue'
          ? 'Pending'
          : sub.paymentStatus || 'Pending',
      penaltyAmountInr: 0,
      finalPayableInr: totalBeforePenalty,
    };
  }

  const overdueDays = Math.max(
    1,
    Math.ceil((nowMs - graceMs) / (1000 * 60 * 60 * 24))
  );
  const val = Math.max(0, Number(sub.penaltyValue || 0));
  const singlePenalty =
    sub.penaltyType === 'percentage'
      ? round2((totalBeforePenalty * val) / 100)
      : round2(val);
  const penaltyAmountInr =
    sub.penaltyFrequency === 'per_day'
      ? round2(singlePenalty * overdueDays)
      : singlePenalty;

  return {
    ...sub,
    totalAmountInr: totalBeforePenalty,
    paymentStatus: 'Overdue',
    penaltyAmountInr,
    finalPayableInr: round2(totalBeforePenalty + penaltyAmountInr),
  };
}

export interface RentBannerState {
  kind: 'overdue' | 'due_today';
  title: string;
  subtitle: string;
}

export function getOverdueDaysCount(
  sub: DriverSubscriptionInfo | null | undefined,
  now: Date = new Date()
): number {
  if (!sub || sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived') {
    return 0;
  }
  const graceMs = resolveGraceEndsMs(sub);
  const nowMs = now.getTime();
  if (Number.isNaN(graceMs) || nowMs <= graceMs) {
    return 0;
  }
  return Math.max(1, Math.ceil((nowMs - graceMs) / (1000 * 60 * 60 * 24)));
}

export function getRentBannerState(
  sub: DriverSubscriptionInfo | null | undefined,
  now: Date = new Date()
): RentBannerState | null {
  if (sub && (sub.paymentStatus === 'Paid' || sub.paymentStatus === 'Waived')) {
    return null;
  }

  if (sub && sub.paymentStatus === 'Overdue') {
    const dueLabel = formatReadableShortDate(sub.cycleEndDate);
    const totalLabel = `₹${Number(sub.finalPayableInr || 0).toLocaleString('en-IN')}`;
    const overdueDays = getOverdueDaysCount(sub, now);
    const daysSuffix =
      sub.penaltyFrequency === 'per_day' && overdueDays > 0
        ? ` • ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'}`
        : '';
    const penaltyLabel =
      sub.penaltyAmountInr > 0
        ? ` (incl. ₹${Number(sub.penaltyAmountInr).toLocaleString('en-IN')} penalty${daysSuffix})`
        : '';
    return {
      kind: 'overdue',
      title:
        sub.frequency === 'weekly'
          ? "Last Week's Payment Overdue"
          : 'Payment Overdue',
      subtitle: `Due ${dueLabel}. Please pay ${totalLabel}${penaltyLabel}.`,
    };
  }

  const isSaturday = now.getDay() === 6;
  const today = localYmd(now);
  if (isSaturday && (!sub || !sub.cycleEndDate || sub.cycleEndDate === today)) {
    return {
      kind: 'due_today',
      title: 'Today is Last Date to Pay Rent',
      subtitle: sub?.finalPayableInr
        ? `Please make your ₹${Number(sub.finalPayableInr).toLocaleString('en-IN')} payment today.`
        : 'Please make your weekly rent payment today.',
    };
  }

  return null;
}
