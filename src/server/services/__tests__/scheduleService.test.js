// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryTypes } from 'sequelize';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  resolveSemesterId: vi.fn(),
  scheduleFindAll: vi.fn(),
  scheduleDestroy: vi.fn(),
  scheduleBulkCreate: vi.fn(),
  tutorFindByPk: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query, transaction: mocks.transaction } }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));
vi.mock('../../models/Schedule.js', () => ({
  default: {
    findAll: mocks.scheduleFindAll,
    destroy: mocks.scheduleDestroy,
    bulkCreate: mocks.scheduleBulkCreate,
  },
}));
vi.mock('../../models/Tutor.js', () => ({ default: { findByPk: mocks.tutorFindByPk } }));

import {
  listAllSchedules,
  listTutorSchedules,
  updateTutorSchedules,
  clearTutorSchedules,
} from '../scheduleService.js';
import { NotFoundError, ValidationError } from '../errors.js';

let transaction;

beforeEach(() => {
  vi.resetAllMocks();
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
  mocks.resolveSemesterId.mockResolvedValue(7);
  mocks.tutorFindByPk.mockResolvedValue({ tutor_id: 3 });
});

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('scheduleService reads', () => {
  it('lists all schedules for the resolved semester', async () => {
    const rows = [{ schedule_id: 1 }];
    mocks.query.mockResolvedValue(rows);

    await expect(listAllSchedules({ semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7', {});
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('WHERE s.semester_id = :semester_id'), {
      type: QueryTypes.SELECT,
      replacements: { semester_id: 7 },
    });
  });

  it('lists tutor schedules', async () => {
    const rows = [{ schedule_id: 2 }];
    mocks.scheduleFindAll.mockResolvedValue(rows);

    await expect(listTutorSchedules({ tutorId: '3', semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.scheduleFindAll).toHaveBeenCalledWith({ where: { user_id: '3', semester_id: 7 } });
  });

  it('maps missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));

    await expect(listAllSchedules({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(listTutorSchedules({ tutorId: 3 })).rejects.toEqual(new NotFoundError('No current semester is set'));
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.scheduleFindAll).not.toHaveBeenCalled();
  });
});

describe('updateTutorSchedules', () => {
  it('replaces schedules transactionally, skipping invalid blocks', async () => {
    const updated = [{ schedule_id: 9, day: 'Monday' }];
    mocks.scheduleFindAll.mockResolvedValue(updated);

    await expect(updateTutorSchedules({
      tutorId: ' 3 ',
      semesterId: '7',
      schedules: [
        { days: ['Monday', 'Wednesday'], start_time: '09:00', end_time: '11:00' },
        { days: 'Friday', start_time: '12:00', end_time: '13:00' },
        { start_time: '14:00', end_time: '15:00' },
      ],
    })).resolves.toBe(updated);

    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7', {});
    expect(mocks.tutorFindByPk).toHaveBeenCalledWith('3', { transaction });
    expect(mocks.scheduleDestroy).toHaveBeenCalledWith({
      where: { user_id: '3', semester_id: 7 },
      transaction,
    });
    expect(mocks.scheduleBulkCreate).toHaveBeenCalledWith([
      { user_id: '3', day: 'Monday', start_time: '09:00', end_time: '11:00', semester_id: 7 },
      { user_id: '3', day: 'Wednesday', start_time: '09:00', end_time: '11:00', semester_id: 7 },
    ], { transaction });
    expect(mocks.scheduleFindAll).toHaveBeenCalledWith({
      where: { user_id: '3', semester_id: 7 },
      order: [['day', 'ASC'], ['start_time', 'ASC']],
      transaction,
    });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('clears schedules without bulkCreate for an empty list', async () => {
    mocks.scheduleFindAll.mockResolvedValue([]);

    await updateTutorSchedules({ tutorId: 3, semesterId: 7, schedules: [] });

    expect(mocks.scheduleDestroy).toHaveBeenCalledWith({
      where: { user_id: '3', semester_id: 7 },
      transaction,
    });
    expect(mocks.scheduleBulkCreate).not.toHaveBeenCalled();
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rejects a non-array schedules payload', async () => {
    await expect(updateTutorSchedules({ tutorId: 3, semesterId: 7, schedules: 'bad' }))
      .rejects.toEqual(new ValidationError('schedules must be an array'));
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing tutor and rolls back', async () => {
    mocks.tutorFindByPk.mockResolvedValue(null);

    await expect(updateTutorSchedules({ tutorId: 3, semesterId: 7, schedules: [] }))
      .rejects.toEqual(new NotFoundError('Tutor not found'));
    expectRollback();
    expect(mocks.scheduleDestroy).not.toHaveBeenCalled();
  });

  it('rolls back a failed write', async () => {
    const failure = new Error('destroy failed');
    mocks.scheduleDestroy.mockRejectedValue(failure);

    await expect(updateTutorSchedules({ tutorId: 3, semesterId: 7, schedules: [] })).rejects.toBe(failure);
    expectRollback();
    expect(mocks.scheduleBulkCreate).not.toHaveBeenCalled();
  });
});

describe('clearTutorSchedules', () => {
  it('deletes schedules in a transaction', async () => {
    await expect(clearTutorSchedules({ tutorId: 3, semesterId: 7 })).resolves.toBeUndefined();
    expect(mocks.tutorFindByPk).toHaveBeenCalledWith('3', { transaction });
    expect(mocks.scheduleDestroy).toHaveBeenCalledWith({
      where: { user_id: '3', semester_id: 7 },
      transaction,
    });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rejects a missing tutor', async () => {
    mocks.tutorFindByPk.mockResolvedValue(null);

    await expect(clearTutorSchedules({ tutorId: 3, semesterId: 7 }))
      .rejects.toEqual(new NotFoundError('Tutor not found'));
    expectRollback();
  });
});
