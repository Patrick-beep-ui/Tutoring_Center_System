// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  detailFindByPk: vi.fn(),
  studentFindOne: vi.fn(),
  tutorSessionFindOne: vi.fn(),
  userFindOne: vi.fn(),
  feedbackFindOne: vi.fn(),
  feedbackCreate: vi.fn(),
}));

vi.mock('../../connection.js', () => ({
  default: { query: mocks.query, transaction: mocks.transaction, QueryTypes: { SELECT: 'SELECT' } },
}));
vi.mock('../../models/SessionDetail.js', () => ({ default: { findByPk: mocks.detailFindByPk } }));
vi.mock('../../models/SessionStudent.js', () => ({ default: { findOne: mocks.studentFindOne } }));
vi.mock('../../models/TutorSession.js', () => ({ default: { findOne: mocks.tutorSessionFindOne } }));
vi.mock('../../models/User.js', () => ({ default: { findOne: mocks.userFindOne } }));
vi.mock('../../models/SessionFeedback.js', () => ({
  default: { findOne: mocks.feedbackFindOne, create: mocks.feedbackCreate },
}));

import { createFeedback, listFeedbacks } from '../feedbackService.js';
import { NotFoundError, ValidationError } from '../errors.js';

let transaction;

beforeEach(() => {
  vi.clearAllMocks();
  transaction = { commit: vi.fn(), rollback: vi.fn() };
  mocks.transaction.mockImplementation(async (callback) => {
    try {
      const result = await callback(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  });
  mocks.userFindOne.mockResolvedValue({ user_id: 12 });
  mocks.feedbackFindOne.mockResolvedValue(null);
  mocks.feedbackCreate.mockResolvedValue({ feedback_id: 1 });
});

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('createFeedback', () => {
  it('authorizes an individual session member and writes feedback in a transaction', async () => {
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5, session_type: 'individual' });
    mocks.tutorSessionFindOne.mockResolvedValue({ session_id: 5 });

    await expect(createFeedback({ sessionId: 5, rating: 4, feedback: 'Good', userKuId: 'KU001' }))
      .resolves.toBeUndefined();

    expect(mocks.detailFindByPk).toHaveBeenCalledWith(5, { transaction });
    expect(mocks.tutorSessionFindOne).toHaveBeenCalledWith({
      where: { session_id: 5, student_id: 'KU001' },
      transaction,
    });
    expect(mocks.studentFindOne).not.toHaveBeenCalled();
    expect(mocks.userFindOne).toHaveBeenCalledWith({ where: { ku_id: 'KU001' }, transaction });
    expect(mocks.feedbackFindOne).toHaveBeenCalledWith({
      where: { session_id: 5, user_id: 12 },
      transaction,
    });
    expect(mocks.feedbackCreate).toHaveBeenCalledWith({
      session_id: 5,
      user_id: 12,
      rating: 4,
      feedback_text: 'Good',
    }, { transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('authorizes a group session member via SessionStudent', async () => {
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5, session_type: 'group' });
    mocks.studentFindOne.mockResolvedValue({ session_id: 5, student_id: 'KU001' });

    await expect(createFeedback({ sessionId: 5, rating: 5, feedback: 'Great', userKuId: 'KU001' }))
      .resolves.toBeUndefined();

    expect(mocks.studentFindOne).toHaveBeenCalledWith({
      where: { session_id: 5, student_id: 'KU001' },
      transaction,
    });
    expect(mocks.tutorSessionFindOne).not.toHaveBeenCalled();
    expect(mocks.feedbackCreate).toHaveBeenCalledWith(expect.objectContaining({ rating: 5 }), { transaction });
  });

  it('rejects an unauthorized user without creating feedback', async () => {
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5 });
    mocks.tutorSessionFindOne.mockResolvedValue(null);

    await expect(createFeedback({ sessionId: 5, rating: 4, feedback: 'Hi', userKuId: 'KU999' }))
      .rejects.toEqual(new NotFoundError('Session not found'));
    expectRollback();
    expect(mocks.userFindOne).not.toHaveBeenCalled();
    expect(mocks.feedbackCreate).not.toHaveBeenCalled();
  });

  it('rejects when the user record is missing', async () => {
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5 });
    mocks.tutorSessionFindOne.mockResolvedValue({ session_id: 5 });
    mocks.userFindOne.mockResolvedValue(null);

    await expect(createFeedback({ sessionId: 5, rating: 4, feedback: 'Hi', userKuId: 'KU001' }))
      .rejects.toEqual(new NotFoundError('User not found'));
    expectRollback();
    expect(mocks.feedbackCreate).not.toHaveBeenCalled();
  });

  it('rejects duplicate feedback', async () => {
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5 });
    mocks.tutorSessionFindOne.mockResolvedValue({ session_id: 5 });
    mocks.feedbackFindOne.mockResolvedValue({ feedback_id: 7 });

    await expect(createFeedback({ sessionId: 5, rating: 4, feedback: 'Hi', userKuId: 'KU001' }))
      .rejects.toEqual(new ValidationError('Feedback already submitted for this session by this user'));
    expectRollback();
    expect(mocks.feedbackCreate).not.toHaveBeenCalled();
  });

  it('rolls back a failed write', async () => {
    const failure = new Error('insert failed');
    mocks.detailFindByPk.mockResolvedValue({ session_id: 5 });
    mocks.tutorSessionFindOne.mockResolvedValue({ session_id: 5 });
    mocks.feedbackCreate.mockRejectedValue(failure);

    await expect(createFeedback({ sessionId: 5, rating: 4, feedback: 'Hi', userKuId: 'KU001' }))
      .rejects.toBe(failure);
    expectRollback();
  });
});

describe('listFeedbacks', () => {
  it('returns feedback rows without filters', async () => {
    const rows = [{ feedback_id: 1 }];
    mocks.query.mockResolvedValue(rows);

    await expect(listFeedbacks({})).resolves.toBe(rows);
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE 1 = 1 \n    GROUP BY'),
      { type: 'SELECT', replacements: {} },
    );
  });

  it('applies inclusive date range filters', async () => {
    mocks.query.mockResolvedValue([]);

    await listFeedbacks({ dateFrom: '2026-01-01', dateTo: '2026-01-31' });

    const [sql, options] = mocks.query.mock.calls[0];
    expect(sql).toContain('AND f.created_at >= :date_from');
    expect(sql).toContain('AND f.created_at < DATE_ADD(:date_to, INTERVAL 1 DAY)');
    expect(options).toEqual({
      type: 'SELECT',
      replacements: { date_from: '2026-01-01', date_to: '2026-01-31' },
    });
  });

  it.each([
    { dateFrom: 'not-a-date' },
    { dateTo: 'bad' },
    { dateFrom: '2026-02-01', dateTo: '2026-01-01' },
  ])('rejects invalid date range %j', async (input) => {
    await expect(listFeedbacks(input)).rejects.toEqual(new ValidationError('Invalid date range'));
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
