import { DriverRequestItem } from '../protocol/types';

function localYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type RequiredLeaveOdoStep = 'before' | 'after' | null;

/**
 * Determines if a leave request automatically requires an odometer photo right now:
 * - Start ODO ('before'): on fromDate (start of leave day) onwards, or immediately if admin set odoStage='before_required'.
 * - Return ODO ('after'): on toDate (or fromDate) from 10:00 PM onwards (or after toDate), once Start ODO is uploaded — or immediately if admin set odoStage='after_required'.
 */
export function getRequiredLeaveOdoStep(
  req: DriverRequestItem | null | undefined,
  now: Date = new Date()
): RequiredLeaveOdoStep {
  if (!req || req.kind !== 'leave') return null;
  if (req.status === 'Rejected' || req.odoStage === 'approved_no_bill') {
    return null;
  }

  // Explicit admin manual trigger overrides status/date/time (works even for pre-approved leaves)
  if (req.odoStage === 'before_required' && !req.beforeOdoPhotoUrl) {
    return 'before';
  }
  if (req.odoStage === 'after_required' && !req.afterOdoPhotoUrl) {
    return 'after';
  }

  if (req.status === 'Approved') {
    return null;
  }

  if (!req.fromDate) return null;
  const today = localYmd(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const startYmd = req.fromDate.slice(0, 10);
  const endYmd = (req.toDate || req.fromDate).slice(0, 10);

  // Automatic Start ODO on the leave start date onwards
  if (!req.beforeOdoPhotoUrl && today >= startYmd) {
    return 'before';
  }

  // Automatic Return ODO at 10:00 PM on the leave end date onwards (after Start ODO is submitted)
  if (
    Boolean(req.beforeOdoPhotoUrl) &&
    !req.afterOdoPhotoUrl &&
    (today > endYmd || (today === endYmd && minutes >= 22 * 60))
  ) {
    return 'after';
  }

  return null;
}

export function isLeaveOdoPromptDueNow(
  req: DriverRequestItem | null | undefined,
  now: Date = new Date()
): boolean {
  return getRequiredLeaveOdoStep(req, now) !== null;
}
