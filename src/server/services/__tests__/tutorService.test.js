// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryTypes } from 'sequelize';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  resolveSemesterId: vi.fn(),
  userSave: vi.fn(),
  tutorSave: vi.fn(),
  contactSave: vi.fn(),
  scheduleSave: vi.fn(),
  tutorCourseSave: vi.fn(),
  tutorCourseDestroy: vi.fn(),
  tutorCourseBulkCreate: vi.fn(),
  tutorFindAll: vi.fn(),
  tutorFindByPk: vi.fn(),
  userCtor: vi.fn(),
  tutorCtor: vi.fn(),
  contactCtor: vi.fn(),
  scheduleCtor: vi.fn(),
  tutorCourseCtor: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query, transaction: mocks.transaction } }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));
vi.mock('../../models/User.js', () => ({ default: mocks.userCtor }));
vi.mock('../../models/Tutor.js', () => ({
  default: Object.assign(mocks.tutorCtor, { findAll: mocks.tutorFindAll, findByPk: mocks.tutorFindByPk }),
}));
vi.mock('../../models/Contact.js', () => ({ default: mocks.contactCtor }));
vi.mock('../../models/Schedule.js', () => ({ default: mocks.scheduleCtor }));
vi.mock('../../models/TutorCourse.js', () => ({
  default: Object.assign(mocks.tutorCourseCtor, {
    destroy: mocks.tutorCourseDestroy,
    bulkCreate: mocks.tutorCourseBulkCreate,
  }),
}));

import {
  listTutors,
  listTutorsByUser,
  createTutor,
  getTutorById,
  updateTutorCourses,
} from '../tutorService.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';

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
  mocks.tutorFindAll.mockResolvedValue([{ tutor_id: 21 }]);

  mocks.userCtor.mockImplementation(function (data) {
    Object.assign(this, data, { user_id: 21 });
    this.save = mocks.userSave;
  });
  mocks.tutorCtor.mockImplementation(function (data) {
    Object.assign(this, data);
    this.save = mocks.tutorSave;
  });
  mocks.contactCtor.mockImplementation(function (data) {
    Object.assign(this, data);
    this.save = mocks.contactSave;
  });
  mocks.scheduleCtor.mockImplementation(function (data) {
    Object.assign(this, data);
    this.save = mocks.scheduleSave;
  });
  mocks.tutorCourseCtor.mockImplementation(function (data) {
    Object.assign(this, data);
    this.save = mocks.tutorCourseSave;
  });
});

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('tutorService reads', () => {
  it('lists tutors for the resolved semester', async () => {
    const rows = [{ tutor_id: 'KU001' }];
    mocks.query.mockResolvedValue(rows);

    await expect(listTutors({ semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("WHERE tc.status = 'Given'"), {
      type: QueryTypes.SELECT,
      replacements: { semester_id: 7 },
    });
  });

  it('lists tutors by student user with sanitized id', async () => {
    const rows = [{ tutor_id: 'KU002' }];
    mocks.query.mockResolvedValue(rows);

    await expect(listTutorsByUser({ userId: ' 5 ', semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('Received'), {
      type: QueryTypes.SELECT,
      replacements: { user_id: '5', semester_id: 7 },
    });
  });

  it('propagates missing semester errors from listTutors without wrapping', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(listTutors({})).rejects.toThrow('No current semester is set');
    await expect(listTutorsByUser({ userId: 5 })).rejects.toThrow('No current semester is set');
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('gets tutor by id with sanitized tutor id', async () => {
    const rows = [{ tutor_id: 'KU003' }];
    mocks.query.mockResolvedValue(rows);

    await expect(getTutorById({ tutorId: ' KU003 ' })).resolves.toBe(rows);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('t.tutor_id = :tutor_id'), {
      type: QueryTypes.SELECT,
      replacements: { tutor_id: 'KU003' },
    });
  });
});

describe('createTutor', () => {
  it('creates user, tutor, contact, schedules, and courses in one transaction', async () => {
    await expect(createTutor({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      kuId: 'KU001',
      majorId: 2,
      phoneNumber: '123',
      courseIds: [4, 8],
      schedules: [{ days: ['Monday', 'Wednesday'], start_time: '09:00', end_time: '11:00' }],
    })).resolves.toEqual([{ tutor_id: 21 }]);

    expect(mocks.resolveSemesterId).toHaveBeenCalledWith(null);
    expect(mocks.userCtor).toHaveBeenCalledWith({
      first_name: 'Jane',
      last_name: 'Doe',
      email: 'jane@example.com',
      role: 'tutor',
      ku_id: 'KU001',
      major_id: 2,
    });
    expect(mocks.tutorCtor).toHaveBeenCalledWith({ tutor_id: 21, user_id: 21 });
    expect(mocks.contactCtor).toHaveBeenCalledWith({ user_id: 21, phone_number: '123' });
    expect(mocks.scheduleCtor).toHaveBeenCalledTimes(2);
    expect(mocks.scheduleSave).toHaveBeenCalledTimes(2);
    expect(mocks.tutorCourseSave).toHaveBeenCalledTimes(2);
    expect(mocks.tutorFindAll).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('skips non-array schedules and courseIds', async () => {
    await createTutor({ firstName: 'A', lastName: 'B', email: 'a@b.c', kuId: 'K', majorId: 1 });

    expect(mocks.scheduleCtor).not.toHaveBeenCalled();
    expect(mocks.tutorCourseCtor).not.toHaveBeenCalled();
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('maps SequelizeUniqueConstraintError to ConflictError with exact message and rolls back', async () => {
    const duplicate = Object.assign(new Error('duplicate'), {
      name: 'SequelizeUniqueConstraintError',
      errors: [{ path: 'email', value: 'jane@example.com' }],
    });
    mocks.userSave.mockRejectedValue(duplicate);

    await expect(createTutor({ email: 'jane@example.com' }))
      .rejects.toEqual(new ConflictError('The value "jane@example.com" already exists.'));
    expectRollback();
    expect(mocks.tutorSave).not.toHaveBeenCalled();
  });

  it('rolls back unexpected errors', async () => {
    const failure = new Error('schedule save failed');
    mocks.scheduleSave.mockRejectedValue(failure);

    await expect(createTutor({ schedules: [{ days: ['Monday'], start_time: '09:00', end_time: '10:00' }] }))
      .rejects.toBe(failure);
    expectRollback();
    expect(mocks.tutorFindAll).not.toHaveBeenCalled();
  });
});

describe('updateTutorCourses', () => {
  it('replaces courses with Given status and returns updated courses', async () => {
    const rows = [{ course_id: 4 }];
    mocks.query.mockResolvedValue(rows);

    await expect(updateTutorCourses({ tutorId: ' 3 ', courseIds: [4], semesterId: '7' })).resolves.toBe(rows);

    expect(mocks.tutorCourseDestroy).toHaveBeenCalledWith({
      where: { user_id: '3', status: 'Given', semester_id: 7 },
      transaction,
    });
    expect(mocks.tutorCourseBulkCreate).toHaveBeenCalledWith([
      { course_id: 4, user_id: '3', status: 'Given', semester_id: 7 },
    ], { transaction });
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("uc.status = 'Given'"), {
      replacements: { user_id: '3', semester_id: 7 },
      type: QueryTypes.SELECT,
    });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('skips bulkCreate for an empty array', async () => {
    mocks.query.mockResolvedValue([]);
    await updateTutorCourses({ tutorId: 3, courseIds: [], semesterId: 7 });
    expect(mocks.tutorCourseBulkCreate).not.toHaveBeenCalled();
  });

  it('rejects non-array course_ids', async () => {
    await expect(updateTutorCourses({ tutorId: 3, courseIds: 'bad', semesterId: 7 }))
      .rejects.toEqual(new ValidationError('course_ids must be an array'));
  });

  it('rejects a missing tutor', async () => {
    mocks.tutorFindByPk.mockResolvedValue(null);
    await expect(updateTutorCourses({ tutorId: 3, courseIds: [], semesterId: 7 }))
      .rejects.toEqual(new NotFoundError('Tutor not found'));
  });

  it('maps missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(updateTutorCourses({ tutorId: 3, courseIds: [] }))
      .rejects.toEqual(new NotFoundError('No current semester is set'));
  });

  it('rolls back a failed destroy', async () => {
    const failure = new Error('destroy failed');
    mocks.tutorCourseDestroy.mockRejectedValue(failure);

    await expect(updateTutorCourses({ tutorId: 3, courseIds: [4], semesterId: 7 })).rejects.toBe(failure);
    expectRollback();
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
