import { describe, expect, it } from 'vitest';
import { DriverRequestItem } from '../src/protocol/types';
import { getRequiredLeaveOdoStep } from '../src/services/leaveOdoWindow';

const baseLeave: DriverRequestItem = {
  id: 'lve-test-1',
  kind: 'leave',
  title: 'Personal',
  fromDate: '2026-12-10',
  toDate: '2026-12-10',
  status: 'Pending',
  createdAt: '2026-12-06T10:00:00+05:30',
};

describe('getRequiredLeaveOdoStep (auto start + 10PM return)', () => {
  it('does not ask before the leave start date automatically', () => {
    expect(getRequiredLeaveOdoStep(baseLeave, new Date('2026-12-09T23:59:00+05:30'))).toBeNull();
  });

  it('automatically asks for Start ODO starting on fromDate (anytime that day)', () => {
    expect(getRequiredLeaveOdoStep(baseLeave, new Date('2026-12-10T00:05:00+05:30'))).toBe('before');
    expect(getRequiredLeaveOdoStep(baseLeave, new Date('2026-12-10T14:00:00+05:30'))).toBe('before');
  });

  it('waits until 10:00 PM on toDate before automatically asking Return ODO', () => {
    const afterStart: DriverRequestItem = {
      ...baseLeave,
      beforeOdoPhotoUrl: 'data:image/jpeg;base64,abc',
      odoStage: 'before_submitted',
    };
    expect(getRequiredLeaveOdoStep(afterStart, new Date('2026-12-10T21:59:00+05:30'))).toBeNull();
    expect(getRequiredLeaveOdoStep(afterStart, new Date('2026-12-10T22:00:00+05:30'))).toBe('after');
    expect(getRequiredLeaveOdoStep(afterStart, new Date('2026-12-11T09:00:00+05:30'))).toBe('after');
  });

  it('allows admin manual trigger to override date/time immediately', () => {
    expect(
      getRequiredLeaveOdoStep(
        { ...baseLeave, odoStage: 'before_required' },
        new Date('2026-12-06T10:00:00+05:30')
      )
    ).toBe('before');
    expect(
      getRequiredLeaveOdoStep(
        { ...baseLeave, odoStage: 'after_required' },
        new Date('2026-12-06T10:00:00+05:30')
      )
    ).toBe('after');
  });

  it('stops prompting once approved, rejected, or both photos uploaded', () => {
    const bothDone: DriverRequestItem = {
      ...baseLeave,
      beforeOdoPhotoUrl: 'data:image/jpeg;base64,a',
      afterOdoPhotoUrl: 'data:image/jpeg;base64,b',
      odoStage: 'after_submitted',
    };
    expect(getRequiredLeaveOdoStep(bothDone, new Date('2026-12-11T10:00:00+05:30'))).toBeNull();
    expect(getRequiredLeaveOdoStep({ ...baseLeave, status: 'Approved' }, new Date('2026-12-10T10:00:00+05:30'))).toBeNull();
    expect(getRequiredLeaveOdoStep({ ...baseLeave, status: 'Rejected' }, new Date('2026-12-10T10:00:00+05:30'))).toBeNull();
  });
});
