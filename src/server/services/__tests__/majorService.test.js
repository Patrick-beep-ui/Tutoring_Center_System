// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../connection.js', () => ({ default: { transaction: vi.fn() } }));
vi.mock('../../models/Major.js', () => ({
  default: { findAll: vi.fn(), create: vi.fn(), findByPk: vi.fn() },
}));

import connection from '../../connection.js';
import Major from '../../models/Major.js';
import { listMajors, createMajor, updateMajor, deleteMajor } from '../majorService.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';

let transaction;

beforeEach(() => {
  vi.clearAllMocks();
  transaction = { commit: vi.fn(), rollback: vi.fn() };
  connection.transaction.mockImplementation(async (callback) => {
    try {
      const result = await callback(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  });
});

afterEach(() => vi.restoreAllMocks());

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('majorService', () => {
  it('lists majors without a transaction', async () => {
    const rows = [{ major_id: 1, major_name: 'Mathematics' }];
    Major.findAll.mockResolvedValue(rows);

    await expect(listMajors()).resolves.toBe(rows);
    expect(connection.transaction).not.toHaveBeenCalled();
  });

  it('creates a major in a transaction', async () => {
    const major = { major_id: 1, major_name: 'Mathematics' };
    Major.create.mockResolvedValue(major);

    await expect(createMajor({ majorName: 'Mathematics' })).resolves.toBe(major);
    expect(Major.create).toHaveBeenCalledWith({ major_name: 'Mathematics' }, { transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('maps unique constraint on creation to ConflictError', async () => {
    Major.create.mockRejectedValue(Object.assign(new Error('duplicate'), { name: 'SequelizeUniqueConstraintError' }));

    await expect(createMajor({ majorName: 'Mathematics' })).rejects.toEqual(new ConflictError('This major already exists'));
    expectRollback();
  });

  it('validates the name before any database access', async () => {
    await expect(updateMajor({ majorId: 1, majorName: '  ' })).rejects.toEqual(new ValidationError('Major name is required'));
    expect(connection.transaction).not.toHaveBeenCalled();
    expect(Major.findByPk).not.toHaveBeenCalled();
  });

  it('updates a trimmed name in a transaction', async () => {
    const major = { major_id: 1, major_name: 'Old', save: vi.fn().mockResolvedValue(undefined) };
    Major.findByPk.mockResolvedValue(major);

    await expect(updateMajor({ majorId: '1', majorName: ' Mathematics ' })).resolves.toBe(major);
    expect(Major.findByPk).toHaveBeenCalledWith('1', { transaction });
    expect(major.major_name).toBe('Mathematics');
    expect(major.save).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('maps unique constraint on update to ConflictError', async () => {
    const major = { major_id: 1, save: vi.fn().mockRejectedValue(Object.assign(new Error('duplicate'), { name: 'SequelizeUniqueConstraintError' })) };
    Major.findByPk.mockResolvedValue(major);

    await expect(updateMajor({ majorId: 1, majorName: 'Physics' })).rejects.toEqual(new ConflictError('A major with that name already exists'));
    expectRollback();
  });

  it('deletes a major in a transaction', async () => {
    const major = { major_id: 1, destroy: vi.fn().mockResolvedValue(undefined) };
    Major.findByPk.mockResolvedValue(major);

    await expect(deleteMajor({ majorId: 1 })).resolves.toBeUndefined();
    expect(Major.findByPk).toHaveBeenCalledWith(1, { transaction });
    expect(major.destroy).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it.each([updateMajor, deleteMajor])('rejects a missing major', async (operation) => {
    Major.findByPk.mockResolvedValue(null);

    await expect(operation({ majorId: 99, majorName: 'Physics' })).rejects.toEqual(new NotFoundError('Major not found'));
    expectRollback();
  });
});
