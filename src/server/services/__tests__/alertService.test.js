// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  resolveSemesterId: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query, transaction: mocks.transaction } }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));

import { listAlerts, evaluateAlerts, markAlertRead } from '../alertService.js';
import { NotFoundError, ValidationError } from '../errors.js';

describe('alertService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback) => callback({ tx: true }));
    mocks.resolveSemesterId.mockResolvedValue(7);
  });

  it('lists recent alerts and maps rows', async () => {
    mocks.query.mockResolvedValueOnce([[
      {
        alert_id: 1,
        category_id: 2,
        category_name: 'session_completed',
        severity_level: 'low',
        description: 'desc',
        user_id: 5,
        user_first: 'Jane',
        user_last: 'Doe',
        semester_id: 7,
        source: 'rule',
        message: 'done',
        status: 'unread',
        created_at: '2026-01-01',
      },
    ]]);

    const result = await listAlerts({ semesterId: '7', limit: '10' });

    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7', {});
    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, options] = mocks.query.mock.calls[0];
    expect(sql).toContain("AND a.created_at >= (NOW() - INTERVAL :rc HOUR)");
    expect(sql).toContain('ORDER BY a.created_at DESC, a.alert_id DESC LIMIT :limit');
    expect(options.replacements).toMatchObject({ semester_id: 7, limit: 10, rc: 168 });
    expect(result).toEqual({
      window: 'recent',
      alerts: [{
        alert_id: 1,
        category_id: 2,
        category: 'session_completed',
        severity_level: 'low',
        description: 'desc',
        user_id: 5,
        user_name: 'Jane Doe',
        semester_id: 7,
        source: 'rule',
        message: 'done',
        status: 'unread',
        created_at: '2026-01-01',
      }],
    });
  });

  it('falls back to all-semester alerts when no recent alerts exist', async () => {
    mocks.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{
      alert_id: 9, category_id: 1, category_name: 'x', severity_level: 'high', description: null,
      user_id: null, user_first: null, user_last: null, semester_id: 7, source: 'rule', message: 'old', status: 'read', created_at: '2025-01-01',
    }]]);

    const result = await listAlerts({ semesterId: '7' });

    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0][0]).toContain('INTERVAL :rc HOUR');
    expect(mocks.query.mock.calls[1][0]).not.toContain('INTERVAL :rc HOUR');
    expect(result.window).toBe('fallback');
    expect(result.alerts[0].user_name).toBeNull();
  });

  it('uses range mode and validates date range', async () => {
    mocks.query.mockResolvedValueOnce([[]]);
    await expect(listAlerts({ semesterId: '7', dateFrom: '2026-01-01', dateTo: '2026-01-31', limit: '999' }))
      .resolves.toEqual({ alerts: [], window: 'range' });

    const options = mocks.query.mock.calls[0][1];
    expect(options.replacements).toMatchObject({ date_from: '2026-01-01', date_to: '2026-01-31', limit: 50 });
    expect(mocks.query.mock.calls[0][0]).not.toContain('INTERVAL :rc HOUR');

    await expect(listAlerts({ semesterId: '7', dateFrom: 'bad' })).rejects.toBeInstanceOf(ValidationError);
    await expect(listAlerts({ semesterId: '7', dateFrom: '2026-02-01', dateTo: '2026-01-01' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('maps missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(listAlerts({})).rejects.toEqual(new NotFoundError('No current semester is set'));
  });

  it('marks alert read in a transaction and reports missing alerts', async () => {
    mocks.query.mockResolvedValueOnce([{ affectedRows: 1 }]);
    await expect(markAlertRead({ alertId: '5' })).resolves.toEqual({ message: 'Alert marked as read' });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE alerts SET status = 'read'"),
      { replacements: { id: 5 }, transaction: { tx: true } },
    );

    mocks.query.mockResolvedValueOnce([{ affectedRows: 0 }]);
    await expect(markAlertRead({ alertId: '99' })).rejects.toEqual(new NotFoundError('Alert not found'));
  });

  it('evaluates alerts transactionally and dedupes/inserts generated alerts', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ tutor_id: 1, tutor_user_id: 10, course_name: 'Math', session_id: 55 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 1 }])
      .mockResolvedValueOnce([[{ major_name: 'CS', total: 10, canceled: 3 }]])
      .mockResolvedValueOnce([[{ alert_id: 99 }]])
      .mockResolvedValueOnce([[{ tutor_user_id: 11, first_name: 'Ana', last_name: 'Lopez', total: 10, attended: 5 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 2 }])
      .mockResolvedValueOnce([[{ rating: 5, tutor_user_id: 11, course_name: 'Math', session_id: 55 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 3 }])
      .mockResolvedValueOnce([[{ anchor: 7 }]])
      .mockResolvedValueOnce([[{ user_id: 8, first_name: 'New', last_name: 'Tutor', ku_id: 'KU1' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 4 }])
      .mockResolvedValueOnce([[{ session_status: 'completed', tutor_user_id: 10, course_name: 'Math', sid: 55, uf: 'Jane', ul: 'Doe' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 5 }])
      .mockResolvedValueOnce([[{ uf: 'Stu', ul: 'Dent', content: 'hello' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 6 }])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 7 }]);

    const result = await evaluateAlerts({ semesterId: '7' });

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7', { transaction: { tx: true } });
    expect(result.semester_id).toBe(7);
    expect(result.generated).toEqual(expect.arrayContaining([
      { category: 'unaccepted_session', count: 1 },
      { category: 'low_attendance', count: 1 },
      { category: 'feedback_received', count: 1 },
      { category: 'new_tutor_registered', count: 1 },
      { category: 'session_completed', count: 1 },
      { category: 'comment_added', count: 1 },
      { category: 'weekly_report_ready', count: 1 },
    ]));
    expect(result.generated.find((g) => g.category === 'high_cancellation')).toBeUndefined();
    for (const call of mocks.query.mock.calls) {
      expect(call[1].transaction).toEqual({ tx: true });
    }
  });

  it('propagates evaluation failures (transaction rolls back by wrapper)', async () => {
    const failure = new Error('db down');
    mocks.query.mockRejectedValueOnce(failure);
    const tx = { commit: vi.fn(), rollback: vi.fn() };
    mocks.transaction.mockImplementation(async (callback) => {
      try {
        const r = await callback(tx);
        await tx.commit();
        return r;
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    });
    await expect(evaluateAlerts({ semesterId: '7' })).rejects.toBe(failure);
    expect(tx.rollback).toHaveBeenCalledOnce();
    expect(tx.commit).not.toHaveBeenCalled();
  });
});
