// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryTypes } from 'sequelize';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  resolveSemesterId: vi.fn(),
  userFind: vi.fn(),
  userFindOne: vi.fn(),
  userFindByPk: vi.fn(),
  userSave: vi.fn(),
  contactFindOne: vi.fn(),
  contactSave: vi.fn(),
  contactConstructor: vi.fn(),
  tutorCourseDestroy: vi.fn(),
  tutorCourseBulkCreate: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query, transaction: mocks.transaction } }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));
vi.mock('../../models/Contact.js', () => ({
  default: Object.assign(mocks.contactConstructor, { findOne: mocks.contactFindOne }),
}));
vi.mock('../../models/Major.js', () => ({ default: {} }));
vi.mock('../../models/TutorCourse.js', () => ({
  default: { destroy: mocks.tutorCourseDestroy, bulkCreate: mocks.tutorCourseBulkCreate },
}));
vi.mock('../../models/User.js', () => ({
  default: {
    find: mocks.userFind,
    findOne: mocks.userFindOne,
    findByPk: mocks.userFindByPk,
  },
}));

import {
  listUsers,
  getUser,
  getUserById,
  editUser,
  listUserCourses,
  updateStudentCourses,
} from '../userService.js';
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
  mocks.contactConstructor.mockImplementation(function (data) {
    this.data = data;
    this.save = mocks.contactSave;
  });
});

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('userService reads', () => {
  it('lists users via User.find', async () => {
    const users = [{ user_id: 1 }];
    mocks.userFind.mockResolvedValue(users);
    await expect(listUsers()).resolves.toBe(users);
    expect(mocks.userFind).toHaveBeenCalledWith({});
  });

  it('gets a user with major and contact includes', async () => {
    const user = { user_id: 1 };
    mocks.userFindOne.mockResolvedValue(user);
    await expect(getUser({ userId: 1 })).resolves.toBe(user);
    expect(mocks.userFindOne).toHaveBeenCalledWith({
      where: { user_id: 1 },
      include: [
        { model: {}, attributes: ['major_name'], required: false },
        { model: expect.any(Function), attributes: ['phone_number'], required: false },
      ],
    });
  });

  it('rejects getUser when the user is missing', async () => {
    mocks.userFindOne.mockResolvedValue(null);
    await expect(getUser({ userId: 99 })).rejects.toEqual(new NotFoundError('User not found'));
  });

  it('gets a user by id with contact include', async () => {
    const user = { user_id: 1 };
    mocks.userFindByPk.mockResolvedValue(user);
    await expect(getUserById({ userId: 1 })).resolves.toBe(user);
    expect(mocks.userFindByPk).toHaveBeenCalledWith(1, {
      include: [{ model: expect.any(Function), attributes: ['phone_number'], required: false }],
    });
  });

  it('rejects getUserById when the user is missing', async () => {
    mocks.userFindByPk.mockResolvedValue(null);
    await expect(getUserById({ userId: 99 })).rejects.toEqual(new NotFoundError('User not found'));
  });

  it('lists user courses with sanitized inputs and resolved semester', async () => {
    const rows = [{ course_id: 4 }];
    mocks.query.mockResolvedValue(rows);

    await expect(listUserCourses({ userId: ' 5 ', kuId: ' KU001 ', semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7');
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('user_courses uc'), {
      replacements: { user_id: '5', ku_id: 'KU001', semester_id: 7 },
      type: QueryTypes.SELECT,
    });
  });

  it('maps missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(listUserCourses({ userId: 5, kuId: 'KU001' }))
      .rejects.toEqual(new NotFoundError('No current semester is set'));
    expect(mocks.query).not.toHaveBeenCalled();
  });
});

describe('editUser', () => {
  it('updates user fields and existing contact in a transaction', async () => {
    const user = {
      user_id: 5,
      first_name: 'Old',
      last_name: 'Name',
      email: 'old@example.com',
      save: mocks.userSave,
    };
    const contact = { phone_number: '111', save: mocks.contactSave };
    mocks.userFindByPk.mockResolvedValue(user);
    mocks.contactFindOne.mockResolvedValue(contact);

    await expect(editUser({
      userId: 5,
      first_name: 'New',
      last_name: '',
      email: 'new@example.com',
      phone_number: '222',
    })).resolves.toBe(user);

    expect(mocks.userFindByPk).toHaveBeenCalledWith(5, { transaction });
    expect(mocks.contactFindOne).toHaveBeenCalledWith({ where: { user_id: 5 }, transaction });
    expect(contact.phone_number).toBe('222');
    expect(mocks.contactSave).toHaveBeenCalledWith({ transaction });
    expect(user.first_name).toBe('New');
    expect(user.last_name).toBe('Name');
    expect(user.email).toBe('new@example.com');
    expect(mocks.userSave).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('creates a contact when none exists', async () => {
    const user = { user_id: 5, first_name: 'A', last_name: 'B', email: 'a@b.c', save: mocks.userSave };
    mocks.userFindByPk.mockResolvedValue(user);
    mocks.contactFindOne.mockResolvedValue(null);

    await editUser({ userId: 5, phone_number: '999' });

    expect(mocks.contactConstructor).toHaveBeenCalledWith({ user_id: 5, phone_number: '999' });
    expect(mocks.contactSave).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rejects a missing user', async () => {
    mocks.userFindByPk.mockResolvedValue(null);
    await expect(editUser({ userId: 99 })).rejects.toEqual(new NotFoundError('User not found'));
    expectRollback();
  });
});

describe('updateStudentCourses', () => {
  it('replaces courses transactionally and returns the refreshed course list', async () => {
    const user = { user_id: 5, ku_id: 'KU001' };
    const rows = [{ course_id: 4 }];
    mocks.userFindByPk.mockResolvedValue(user);
    mocks.query.mockResolvedValue(rows);

    await expect(updateStudentCourses({
      userId: ' 5 ',
      courseIds: [4, 8],
      semesterId: '7',
    })).resolves.toBe(rows);

    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7');
    expect(mocks.tutorCourseDestroy).toHaveBeenCalledWith({
      where: { user_id: '5', status: 'Received', semester_id: 7 },
      transaction,
    });
    expect(mocks.tutorCourseBulkCreate).toHaveBeenCalledWith([
      { course_id: 4, user_id: '5', status: 'Received', semester_id: 7 },
      { course_id: 8, user_id: '5', status: 'Received', semester_id: 7 },
    ], { transaction });
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('user_courses uc'), {
      replacements: { user_id: '5', ku_id: 'KU001', semester_id: 7 },
      type: QueryTypes.SELECT,
    });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('skips bulkCreate for an empty array', async () => {
    mocks.userFindByPk.mockResolvedValue({ user_id: 5, ku_id: 'KU001' });
    mocks.query.mockResolvedValue([]);

    await expect(updateStudentCourses({ userId: 5, courseIds: [], semesterId: 7 })).resolves.toEqual([]);
    expect(mocks.tutorCourseBulkCreate).not.toHaveBeenCalled();
  });

  it('rejects non-array course_ids', async () => {
    await expect(updateStudentCourses({ userId: 5, courseIds: 'bad', semesterId: 7 }))
      .rejects.toEqual(new ValidationError('course_ids must be an array'));
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing student', async () => {
    mocks.userFindByPk.mockResolvedValue(null);
    await expect(updateStudentCourses({ userId: 5, courseIds: [], semesterId: 7 }))
      .rejects.toEqual(new NotFoundError('Student not found'));
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('maps missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(updateStudentCourses({ userId: 5, courseIds: [] }))
      .rejects.toEqual(new NotFoundError('No current semester is set'));
  });

  it('rolls back a failed transaction', async () => {
    const failure = new Error('destroy failed');
    mocks.userFindByPk.mockResolvedValue({ user_id: 5, ku_id: 'KU001' });
    mocks.tutorCourseDestroy.mockRejectedValue(failure);

    await expect(updateStudentCourses({ userId: 5, courseIds: [4], semesterId: 7 })).rejects.toBe(failure);
    expectRollback();
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
