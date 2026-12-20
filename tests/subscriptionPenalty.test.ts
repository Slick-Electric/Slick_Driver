import { describe, expect, it } from 'vitest';
import { DriverSubscriptionInfo } from '../src/protocol/types';
import {
  buildNextBillingCycle,
  getRentBannerState,
  refreshSubscriptionPenalty,
} from '../src/services/subscriptionPenalty';

const baseWeeklySub: DriverSubscriptionInfo = {
  planId: 'plan-557cb94a',
  planName: 'Weekly',
  frequency: 'weekly',
  cycleStartDate: '2026-12-11',
  cycleEndDate: '2026-12-12', // Saturday
  activeDays: 2,
  cycleTotalDays: 7,
  isProrated: true,
  baseAmountInr: 198,
  gstEnabled: true,
  gstPercent: 5,
  gstAmountInr: 9.9,
  totalAmountInr: 207.9,
  gracePeriodHours: 24,
  graceEndsAt: '2026-12-13T18:29:59.999Z', // Sunday 23:59:59.999 IST
  penaltyType: 'fixed',
  penaltyValue: 50,
  penaltyFrequency: 'one_time',
  penaltyAmountInr: 0,
  finalPayableInr: 207.9,
  paymentStatus: 'Pending',
  cycleScheduleLabel: 'Weekly (Sun → Sat)',
};

describe('refreshSubscriptionPenalty (weekly Monday cutoff)', () => {
  it('keeps Pending with zero penalty on Saturday due date', () => {
    const sat = new Date('2026-12-12T12:00:00+05:30');
    const out = refreshSubscriptionPenalty(baseWeeklySub, sat)!;
    expect(out.paymentStatus).toBe('Pending');
    expect(out.penaltyAmountInr).toBe(0);
    expect(out.finalPayableInr).toBe(207.9);
  });

  it('keeps Pending with zero penalty during Sunday 24h grace period', () => {
    const sunNight = new Date('2026-12-13T23:59:59+05:30');
    const out = refreshSubscriptionPenalty(baseWeeklySub, sunNight)!;
    expect(out.paymentStatus).toBe('Pending');
    expect(out.penaltyAmountInr).toBe(0);
    expect(out.finalPayableInr).toBe(207.9);
  });

  it('marks Overdue and adds fixed ₹50 penalty starting Monday 00:00:00 IST', () => {
    const monStart = new Date('2026-12-14T00:00:00+05:30');
    const out = refreshSubscriptionPenalty(baseWeeklySub, monStart)!;
    expect(out.paymentStatus).toBe('Overdue');
    expect(out.penaltyAmountInr).toBe(50);
    expect(out.finalPayableInr).toBe(257.9);
  });

  it('adds ₹50 penalty on Saturday 19 Dec 2026 for last week unpaid cycle', () => {
    const satNextWeek = new Date('2026-12-19T23:00:00+05:30');
    const out = refreshSubscriptionPenalty(baseWeeklySub, satNextWeek)!;
    expect(out.paymentStatus).toBe('Overdue');
    expect(out.penaltyAmountInr).toBe(50);
    expect(out.finalPayableInr).toBe(257.9);
    const banner = getRentBannerState(out, satNextWeek);
    expect(banner?.kind).toBe('overdue');
    expect(banner?.title).toBe("Last Week's Payment Overdue");
    expect(banner?.subtitle).toContain('257.9');
    expect(banner?.subtitle).toContain('50 penalty');
  });

  it('never adds penalty for Paid subscriptions', () => {
    const paid: DriverSubscriptionInfo = { ...baseWeeklySub, paymentStatus: 'Paid' };
    const satNextWeek = new Date('2026-12-19T23:00:00+05:30');
    const out = refreshSubscriptionPenalty(paid, satNextWeek)!;
    expect(out.paymentStatus).toBe('Paid');
    expect(out.penaltyAmountInr).toBe(0);
    expect(out.finalPayableInr).toBe(207.9);
    expect(getRentBannerState(out, satNextWeek)).toBeNull();
  });

  it('shows due-today banner on Saturday when current cycle ends today', () => {
    const currentWeekSub: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      cycleStartDate: '2026-12-17',
      cycleEndDate: '2026-12-19',
      graceEndsAt: '2026-12-20T18:29:59.999Z',
      totalAmountInr: 311.85,
      finalPayableInr: 311.85,
    };
    const sat = new Date('2026-12-19T12:00:00+05:30');
    const refreshed = refreshSubscriptionPenalty(currentWeekSub, sat)!;
    expect(refreshed.paymentStatus).toBe('Pending');
    expect(refreshed.penaltyAmountInr).toBe(0);
    const banner = getRentBannerState(refreshed, sat);
    expect(banner?.kind).toBe('due_today');
    expect(banner?.title).toBe('Today is Last Date to Pay Rent');
  });

  it('computes per_day fixed ₹50 penalty and overdue days label after grace period', () => {
    const perDayFixed: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      penaltyFrequency: 'per_day',
    };
    const satNextWeek = new Date('2026-12-19T23:00:00+05:30'); // 6 days overdue
    const out = refreshSubscriptionPenalty(perDayFixed, satNextWeek)!;
    expect(out.paymentStatus).toBe('Overdue');
    expect(out.penaltyAmountInr).toBe(300);
    expect(out.finalPayableInr).toBe(507.9);
    const banner = getRentBannerState(out, satNextWeek);
    expect(banner?.subtitle).toContain('507.9');
    expect(banner?.subtitle).toContain('300 penalty • 6 days');
  });

  it('computes per_day percentage penalty correctly after grace period', () => {
    const perDay: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      penaltyType: 'percentage',
      penaltyValue: 10,
      penaltyFrequency: 'per_day',
    };
    const wed = new Date('2026-12-16T12:00:00+05:30'); // 2.5 days overdue -> 3 days
    const out = refreshSubscriptionPenalty(perDay, wed)!;
    expect(out.paymentStatus).toBe('Overdue');
    expect(out.penaltyAmountInr).toBe(62.37); // 3 * round2(20.79)
    expect(out.finalPayableInr).toBe(270.27);
  });
});

describe('buildNextBillingCycle (auto rollover for advance payment)', () => {
  it('rolls a prorated 2-day Week 1 into full 7-day Week 2 (₹693 + 5% GST = ₹727.65)', () => {
    const paidWeek1: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      paymentStatus: 'Paid',
      paidAt: '2026-12-12T12:00:00.000Z',
      penaltyFrequency: 'per_day',
    };
    const sat = new Date('2026-12-19T12:00:00+05:30');
    const week2 = buildNextBillingCycle(paidWeek1, sat)!;
    expect(week2.cycleStartDate).toBe('2026-12-13');
    expect(week2.cycleEndDate).toBe('2026-12-19');
    expect(week2.activeDays).toBe(7);
    expect(week2.cycleTotalDays).toBe(7);
    expect(week2.isProrated).toBe(false);
    expect(week2.baseAmountInr).toBe(693);
    expect(week2.gstAmountInr).toBe(34.65);
    expect(week2.totalAmountInr).toBe(727.65);
    expect(week2.penaltyAmountInr).toBe(0);
    expect(week2.finalPayableInr).toBe(727.65);
    expect(week2.paymentStatus).toBe('Pending');
    expect(week2.paidAt).toBeUndefined();
    const banner = getRentBannerState(week2, sat);
    expect(banner?.kind).toBe('due_today');
    expect(banner?.subtitle).toContain('727.65');
  });

  it('rolls full Week 2 into future Week 3 (20–26 Dec) ready for advance payment', () => {
    const paidWeek2: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      cycleStartDate: '2026-12-13',
      cycleEndDate: '2026-12-19',
      activeDays: 7,
      cycleTotalDays: 7,
      isProrated: false,
      baseAmountInr: 693,
      gstAmountInr: 34.65,
      totalAmountInr: 727.65,
      finalPayableInr: 727.65,
      paymentStatus: 'Paid',
      penaltyFrequency: 'per_day',
    };
    const sat = new Date('2026-12-19T12:00:00+05:30');
    const week3 = buildNextBillingCycle(paidWeek2, sat)!;
    expect(week3.cycleStartDate).toBe('2026-12-20');
    expect(week3.cycleEndDate).toBe('2026-12-26');
    expect(week3.finalPayableInr).toBe(727.65);
    expect(week3.paymentStatus).toBe('Pending');
    expect(getRentBannerState(week3, sat)).toBeNull();
  });

  it('marks next cycle Overdue with per_day penalty if already past its grace period', () => {
    const paidOldWeek1: DriverSubscriptionInfo = {
      ...baseWeeklySub,
      paymentStatus: 'Paid',
      penaltyFrequency: 'per_day',
    };
    const tueAfterWeek2 = new Date('2026-12-22T12:00:00+05:30'); // 1.5 days past Sun 20 Dec grace -> 2 days
    const week2 = buildNextBillingCycle(paidOldWeek1, tueAfterWeek2)!;
    expect(week2.paymentStatus).toBe('Overdue');
    expect(week2.penaltyAmountInr).toBe(100);
    expect(week2.finalPayableInr).toBe(827.65);
  });
});
