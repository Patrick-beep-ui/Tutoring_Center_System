// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../connection.js', () => ({ default: { query: vi.fn(), transaction: vi.fn() } }));
vi.mock('../../models/Course.js', () => ({
  default: { findAll: vi.fn(), findOne: vi.fn(), findByPk: vi.fn(), create: vi.fn() },
}));
vi.mock('../../models/Major.js', () => ({ default: {} }));
vi.mock('../../models/Semester.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../../models/TutorCourse.js', () => ({ default: {} }));
vi.mock('../../models/SemesterCourse.js', () => ({
  default: { create: vi.fn(), findOrCreate: vi.fn(), findOne: vi.fn() },
}));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: vi.fn() }));

import connection from '../../connection.js';
import Course from '../../models/Course.js';
import SemesterCourse from '../../models/SemesterCourse.js';
import Semester from '../../models/Semester.js';
import { resolveSemesterId } from '../../utils/currentSemester.js';
import * as service from '../courseService.js';
import * as controller from '../../controllers/coursesController.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';

const input = { className: 'Calculus', courseCode: 'MAT101', courseCredits: 3, majorId: 2 };
const rosterInput = { courseId: '7', semesterId: 'current' };
const actualSemesterResolver = await vi.importActual('../../utils/currentSemester.js');
let transaction;

function response() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
}

beforeEach(() => {
  vi.resetAllMocks();
  transaction = { commit: vi.fn(), rollback: vi.fn() };
  connection.transaction.mockResolvedValue(transaction);
  resolveSemesterId.mockResolvedValue(4);
});

describe('course creation', () => {
  it('includes the actual current-semester lookup in the creation transaction', async () => {
    resolveSemesterId.mockImplementation(actualSemesterResolver.resolveSemesterId);
    Semester.findOne.mockResolvedValue({ semester_id: 4 });
    Course.create.mockResolvedValue({ course_id: 7 });
    await service.createCourse(input);
    expect(Semester.findOne).toHaveBeenCalledWith({ where: { is_current: true }, transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('keeps the semester resolver compatible with callers without a transaction', async () => {
    Semester.findOne.mockResolvedValue({ semester_id: 4 });
    await expect(actualSemesterResolver.resolveSemesterId(null)).resolves.toBe(4);
    expect(Semester.findOne).toHaveBeenCalledWith({ where: { is_current: true } });
    Semester.findOne.mockClear();
    await expect(actualSemesterResolver.resolveSemesterId('8', { transaction })).resolves.toBe(8);
    expect(Semester.findOne).not.toHaveBeenCalled();
  });

  it('creates a course and current-semester offering in the same transaction before committing', async () => {
    const course = { course_id: 7 };
    Course.create.mockResolvedValue(course);

    await expect(service.createCourse(input)).resolves.toBe(course);

    expect(Course.create).toHaveBeenCalledWith({
      course_name: 'Calculus', course_code: 'MAT101', credits: 3, major_id: 2,
    }, { transaction });
    expect(SemesterCourse.create).toHaveBeenCalledWith({ semester_id: 4, course_id: 7 }, { transaction });
    expect(Course.findOne).toHaveBeenCalledWith({ where: { course_code: 'MAT101' }, transaction });
    expect(resolveSemesterId).toHaveBeenCalledWith(null, { transaction });
    expect(SemesterCourse.create.mock.invocationCallOrder[0]).toBeLessThan(transaction.commit.mock.invocationCallOrder[0]);
    expect(transaction.rollback).not.toHaveBeenCalled();
  });

  it('rejects a duplicate without creating either record', async () => {
    Course.findOne.mockResolvedValue({ course_id: 7 });
    await expect(service.createCourse(input)).rejects.toBeInstanceOf(ConflictError);
    expect(Course.create).not.toHaveBeenCalled();
    expect(SemesterCourse.create).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('rolls back course creation when there is no current semester', async () => {
    Course.create.mockResolvedValue({ course_id: 7 });
    resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(service.createCourse(input)).rejects.toBeInstanceOf(NotFoundError);
    expect(SemesterCourse.create).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('rolls back when creating the offering fails', async () => {
    Course.create.mockResolvedValue({ course_id: 7 });
    const failure = new Error('write failed');
    SemesterCourse.create.mockRejectedValue(failure);
    await expect(service.createCourse(input)).rejects.toBe(failure);
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });
});

describe('semester course roster', () => {
  it.each([true, false])('reports whether the roster entry was created: %s', async (created) => {
    Course.findByPk.mockResolvedValue({ course_id: 7 });
    SemesterCourse.findOrCreate.mockResolvedValue([{}, created]);
    await expect(service.addCourseToSemester(rosterInput)).resolves.toEqual({ created });
    expect(resolveSemesterId).toHaveBeenCalledWith(null, { transaction });
    expect(Course.findByPk).toHaveBeenCalledWith('7', { transaction });
    expect(SemesterCourse.findOrCreate).toHaveBeenCalledWith({
      where: { semester_id: 4, course_id: '7' },
      defaults: { semester_id: 4, course_id: '7' },
      transaction,
    });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(transaction.rollback).not.toHaveBeenCalled();
    expect(SemesterCourse.findOrCreate.mock.invocationCallOrder[0]).toBeLessThan(transaction.commit.mock.invocationCallOrder[0]);
  });

  it('rejects adding a nonexistent course', async () => {
    await expect(service.addCourseToSemester(rosterInput)).rejects.toThrow('Course not found');
    expect(SemesterCourse.findOrCreate).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('rejects removing a missing roster entry', async () => {
    await expect(service.removeCourseFromSemester(rosterInput)).rejects.toBeInstanceOf(NotFoundError);
    expect(connection.query).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it.each([
    ['assignments', [{ cnt: '2' }], undefined, 'Cannot remove: 2 tutor/student assignment(s) exist for this course in the selected semester. Reassign them first.'],
    ['sessions', [{ cnt: '0' }], [{ cnt: '3' }], 'Cannot remove: 3 session(s) recorded for this course in the selected semester.'],
  ])('protects roster entries referenced by %s', async (_, assignments, sessions, message) => {
    const destroy = vi.fn();
    SemesterCourse.findOne.mockResolvedValue({ destroy });
    connection.query.mockResolvedValueOnce(assignments).mockResolvedValueOnce(sessions);
    await expect(service.removeCourseFromSemester(rosterInput)).rejects.toEqual(new ValidationError(message));
    expect(destroy).not.toHaveBeenCalled();
    expect(connection.query).toHaveBeenCalledTimes(sessions ? 2 : 1);
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('removes the offering only after both reference checks pass', async () => {
    const destroy = vi.fn();
    SemesterCourse.findOne.mockResolvedValue({ destroy });
    connection.query.mockResolvedValue([{ cnt: '0' }]);
    await service.removeCourseFromSemester(rosterInput);
    expect(connection.query).toHaveBeenCalledTimes(2);
    expect(connection.query.mock.invocationCallOrder[1]).toBeLessThan(destroy.mock.invocationCallOrder[0]);
    expect(destroy).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledWith({ transaction });
    expect(resolveSemesterId).toHaveBeenCalledWith(null, { transaction });
    expect(SemesterCourse.findOne).toHaveBeenCalledWith({ where: { semester_id: 4, course_id: '7' }, transaction });
    for (const [, options] of connection.query.mock.calls) {
      expect(options).toEqual({ replacements: { course_id: '7', semester_id: 4 }, type: 'SELECT', transaction });
    }
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(transaction.commit.mock.invocationCallOrder[0]);
    expect(transaction.rollback).not.toHaveBeenCalled();
  });

  it('rolls back a failed roster insertion', async () => {
    Course.findByPk.mockResolvedValue({ course_id: 7 });
    const failure = new Error('insert failed');
    SemesterCourse.findOrCreate.mockRejectedValue(failure);
    await expect(service.addCourseToSemester(rosterInput)).rejects.toBe(failure);
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('rolls back a failed roster deletion', async () => {
    const failure = new Error('delete failed');
    const destroy = vi.fn().mockRejectedValue(failure);
    SemesterCourse.findOne.mockResolvedValue({ destroy });
    connection.query.mockResolvedValue([{ cnt: '0' }]);
    await expect(service.removeCourseFromSemester(rosterInput)).rejects.toBe(failure);
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it('rolls back when a removal reference check fails', async () => {
    const destroy = vi.fn();
    SemesterCourse.findOne.mockResolvedValue({ destroy });
    const failure = new Error('query failed');
    connection.query.mockRejectedValue(failure);
    await expect(service.removeCourseFromSemester(rosterInput)).rejects.toBe(failure);
    expect(destroy).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });

  it.each([service.addCourseToSemester, service.removeCourseFromSemester])('rolls back a roster operation when no current semester exists', async (operation) => {
    resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(operation(rosterInput)).rejects.toBeInstanceOf(NotFoundError);
    expect(Course.findByPk).not.toHaveBeenCalled();
    expect(SemesterCourse.findOne).not.toHaveBeenCalled();
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });
});

describe('course queries', () => {
  it.each([
    ['semester offerings', () => service.listSemesterCourses({ semesterId: 'current' }), null, { semester_id: 4 }],
    ['catalog', () => service.getCatalogWithSemesterFlag({ semesterId: '4' }), '4', { semester_id: 4 }],
    ['major offerings', () => service.listCoursesByMajor({ majorId: '2' }), null, { major_id: '2', semester_id: 4 }],
    ['tutor courses', () => service.listTutorCourses({ tutorId: '9', semesterId: '4' }), '4', { user_id: '9', semester_id: 4 }],
  ])('preserves semester scoping and returns %s', async (_, operation, requested, replacements) => {
    const rows = [{ course_id: 7 }];
    connection.query.mockResolvedValue(rows);
    await expect(operation()).resolves.toBe(rows);
    expect(resolveSemesterId).toHaveBeenCalledWith(requested, {});
    expect(connection.query).toHaveBeenCalledWith(expect.any(String), { replacements, type: 'SELECT' });
  });

  it('does not query offerings when the current semester is missing', async () => {
    resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    await expect(service.listSemesterCourses({ semesterId: 'current' })).rejects.toBeInstanceOf(NotFoundError);
    expect(connection.query).not.toHaveBeenCalled();
  });
});

describe('course HTTP contracts', () => {
  it('preserves course creation status and response fields', async () => {
    const course = { course_id: 7 };
    Course.create.mockResolvedValue(course);
    const res = response();
    await controller.addCourse({ body: { class_name: 'Calculus', course_code: 'MAT101', course_credits: 3, major_id: 2 } }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ msg: 'Course added successfully', course });
  });

  it('maps duplicate courses to the existing 409 response', async () => {
    Course.findOne.mockResolvedValue({ course_id: 7 });
    const res = response();
    await controller.addCourse({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ msg: 'Course already exists with that code' });
  });

  it.each([
    [true, 201, 'Course added to semester roster'],
    [false, 200, 'Course is already in this semester roster'],
  ])('preserves roster insertion response for created=%s', async (created, status, msg) => {
    Course.findByPk.mockResolvedValue({ course_id: 7 });
    SemesterCourse.findOrCreate.mockResolvedValue([{}, created]);
    const res = response();
    await controller.addCourseToSemester({ params: { course_id: '7', semester_id: 'current' } }, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ msg });
  });

  it('preserves the tutor endpoint missing-semester msg key', async () => {
    resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));
    const res = response();
    await controller.getTutorCourses({ params: { tutor_id: '9' }, query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ msg: 'No current semester is set' });
  });

  it('preserves the tutor endpoint unexpected-error key', async () => {
    connection.query.mockRejectedValue(new Error('database unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = response();
      await controller.getTutorCourses({ params: { tutor_id: '9' }, query: {} }, res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: 'Internal server error' });
    } finally {
      log.mockRestore();
    }
  });
});
