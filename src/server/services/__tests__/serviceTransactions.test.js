// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

vi.mock('../../connection.js', () => ({ default: { transaction: vi.fn(), query: vi.fn() } }));
vi.mock('../../models/Semester.js', () => ({ default: { findOne: vi.fn(), findByPk: vi.fn(), create: vi.fn() } }));
vi.mock('../../models/TutorSession.js', () => ({ default: { findOne: vi.fn(), findByPk: vi.fn(), findAll: vi.fn(), create: vi.fn(), count: vi.fn(), destroy: vi.fn() } }));
vi.mock('../../models/SessionDetail.js', () => ({ default: { findOne: vi.fn(), findByPk: vi.fn(), create: vi.fn(), destroy: vi.fn() } }));
vi.mock('../../models/SessionStudent.js', () => ({ default: { findAll: vi.fn(), bulkCreate: vi.fn(), destroy: vi.fn() } }));
vi.mock('../../models/User.js', () => ({ default: { findOne: vi.fn(), findByPk: vi.fn() } }));
vi.mock('../../models/Tutor.js', () => ({ default: { findByPk: vi.fn() } }));
vi.mock('../../models/Course.js', () => ({ default: { findOne: vi.fn(), findByPk: vi.fn() } }));
vi.mock('../../models/Comment.js', () => ({ default: { destroy: vi.fn() } }));
vi.mock('../../models/SessionFeedback.js', () => ({ default: { destroy: vi.fn() } }));
vi.mock('../../mail.js', () => ({
  sendFeedbackEmail: vi.fn(), sendSessionCancelationEmail: vi.fn(),
  sendSessionReassignedFromEmail: vi.fn(), sendSessionReassignedToEmail: vi.fn(), sendSessionRequestEmail: vi.fn(),
}));
vi.mock('../../utils/tokenStore.js', () => ({ tokenStore: { add: vi.fn(), has: vi.fn(), delete: vi.fn() } }));

import connection from '../../connection.js';
import Semester from '../../models/Semester.js';
import TutorSession from '../../models/TutorSession.js';
import SessionDetail from '../../models/SessionDetail.js';
import SessionStudent from '../../models/SessionStudent.js';
import User from '../../models/User.js';
import Tutor from '../../models/Tutor.js';
import Course from '../../models/Course.js';
import { tokenStore } from '../../utils/tokenStore.js';
import { sendFeedbackEmail, sendSessionCancelationEmail, sendSessionRequestEmail, sendSessionReassignedToEmail, sendSessionReassignedFromEmail } from '../../mail.js';
import { addSession, editSession, cancelSession } from '../sessionService.js';
import { createSemester, deleteSemester } from '../semesterService.js';
import { createSessionRequest, acceptSessionRequest, declineSessionRequest } from '../calendarSessionService.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';

let transaction;
const failure = new Error('database write failed');
const data = { student_id: 'KU1', session_date: '2026-12-01', session_time: '10:00', session_hours: 1 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SESSION_SECRET', 'transaction-regression-test-secret');
  transaction = { commit: vi.fn(), rollback: vi.fn() };
  // Emulate Sequelize's managed transaction contract; assertions below verify
  // that each service propagates this transaction and awaits its completion.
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
  Semester.findOne.mockResolvedValue({ semester_id: 4 });
  User.findOne.mockResolvedValue({ user_id: 5, ku_id: 'KU1', email: 'student@example.test', first_name: 'A', last_name: 'Student' });
});

afterEach(() => vi.unstubAllEnvs());

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

function expectCommittedBefore(mock) {
  expect(transaction.commit).toHaveBeenCalledOnce();
  expect(transaction.rollback).not.toHaveBeenCalled();
  expect(transaction.commit.mock.invocationCallOrder[0]).toBeLessThan(mock.mock.invocationCallOrder[0]);
}

function prepareSession() {
  const session = { session_id: 8, tutor_id: 3, course_id: 2, student_id: 'KU1', session_date: data.session_date, session_totalhours: 1 };
  session.update = vi.fn().mockImplementation(async (values) => Object.assign(session, values));
  const detail = { session_time: '10:00', update: vi.fn() };
  TutorSession.findOne.mockResolvedValue(session);
  TutorSession.findByPk.mockResolvedValue(session);
  TutorSession.create.mockResolvedValue(session);
  SessionDetail.findOne.mockResolvedValue(detail);
  SessionDetail.findByPk.mockResolvedValue(detail);
  SessionStudent.findAll.mockResolvedValue([]);
  Course.findOne.mockResolvedValue({ course_name: 'Calculus' });
  return { session, detail };
}

describe('session creation transactions', () => {
  it.each(['individual', 'group'])('preserves %s creation and returns the session list after committing', async (session_type) => {
    prepareSession();
    const student_ids = session_type === 'group' ? ['KU1', 'KU2'] : ['KU1'];
    const rows = [{ session_id: 8 }];
    TutorSession.findAll.mockResolvedValue(rows);
    await expect(addSession({ tutorId: 3, courseId: 2, data: { ...data, session_type, student_ids } })).resolves.toBe(rows);
    expect(Semester.findOne).toHaveBeenCalledWith({ where: { is_current: true }, transaction });
    expect(TutorSession.create).toHaveBeenCalledWith(expect.objectContaining({ semester_id: 4, student_id: 'KU1' }), { transaction });
    expect(SessionDetail.create).toHaveBeenCalledWith(expect.objectContaining({ session_status: 'completed', session_type }), { transaction });
    expect(SessionStudent.bulkCreate).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ student_id: 'KU1' })]), { ignoreDuplicates: true, transaction });
    expect(SessionStudent.bulkCreate.mock.calls[0][0]).toHaveLength(student_ids.length);
    expect(User.findOne).toHaveBeenCalledWith({ where: { ku_id: 'KU1' }, transaction });
    expect(TutorSession.findAll).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(transaction.rollback).not.toHaveBeenCalled();
  });

  it.each(['details', 'participants'])('rolls back creation when %s fail', async (stage) => {
    prepareSession();
    (stage === 'details' ? SessionDetail.create : SessionStudent.bulkCreate).mockRejectedValue(failure);
    await expect(addSession({ tutorId: 3, courseId: 2, data })).rejects.toBe(failure);
    expectRollback();
    expect(TutorSession.findAll).not.toHaveBeenCalled();
  });

  it('preserves the existing null-semester fallback', async () => {
    prepareSession();
    Semester.findOne.mockResolvedValue(null);
    await addSession({ tutorId: 3, courseId: 2, data });
    expect(TutorSession.create).toHaveBeenCalledWith(expect.objectContaining({ semester_id: null }), { transaction });
  });
});

describe('session editing transactions', () => {
  it.each(['individual', 'group'])('preserves %s participants and sends feedback after commit', async (session_type) => {
    const { session, detail } = prepareSession();
    const student_ids = session_type === 'group' ? ['KU1', 'KU2'] : ['KU1'];
    await editSession({ sessionId: 8, data: { ...data, session_type, student_ids, source: 'scheduled' } });
    expect(TutorSession.findOne).toHaveBeenCalledWith({ where: { session_id: 8 }, transaction });
    expect(SessionDetail.findOne).toHaveBeenCalledWith({ where: { session_id: 8 }, transaction });
    expect(detail.update).toHaveBeenCalledWith(expect.objectContaining({ session_status: 'completed', session_type }), { transaction });
    expect(SessionStudent.destroy).toHaveBeenCalledWith({ where: { session_id: 8 }, transaction });
    for (const [, options] of session.update.mock.calls) expect(options).toEqual({ transaction });
    if (session_type === 'group') {
      expect(SessionStudent.bulkCreate).toHaveBeenCalledWith(expect.any(Array), { ignoreDuplicates: false, transaction });
      expect(User.findOne).toHaveBeenCalledWith({ where: { ku_id: 'KU2' }, transaction });
    } else {
      expect(SessionStudent.bulkCreate).not.toHaveBeenCalled();
    }
    expectCommittedBefore(sendFeedbackEmail);
  });

  it('rolls back participant replacement and suppresses emails when insertion fails', async () => {
    prepareSession();
    SessionStudent.bulkCreate.mockRejectedValue(failure);
    await expect(editSession({ sessionId: 8, data: { ...data, session_type: 'group', student_ids: ['KU1', 'KU2'], source: 'scheduled', tutor_id: 9 } })).rejects.toBe(failure);
    expect(SessionStudent.destroy).toHaveBeenCalledWith({ where: { session_id: 8 }, transaction });
    expectRollback();
    expect(sendFeedbackEmail).not.toHaveBeenCalled();
    expect(sendSessionReassignedToEmail).not.toHaveBeenCalled();
    expect(sendSessionReassignedFromEmail).not.toHaveBeenCalled();
  });

  it('sends reassignment notifications after commit', async () => {
    prepareSession();
    Tutor.findByPk.mockImplementation(async (id) => ({ user_id: id }));
    User.findByPk.mockResolvedValue({ email: 'tutor@example.test', first_name: 'A', last_name: 'Tutor' });
    Course.findByPk.mockResolvedValue({ course_name: 'Calculus' });
    await editSession({ sessionId: 8, data: { ...data, tutor_id: 9 } });
    expectCommittedBefore(sendSessionReassignedToEmail);
    expectCommittedBefore(sendSessionReassignedFromEmail);
  });

  it('preserves missing-session rejection', async () => {
    await expect(editSession({ sessionId: 8, data })).rejects.toBeInstanceOf(NotFoundError);
    expectRollback();
    expect(SessionStudent.destroy).not.toHaveBeenCalled();
  });

  it('builds feedback links from applicationUrl without duplicating slashes', async () => {
    prepareSession();
    await editSession({
      sessionId: 8,
      data: { ...data, session_type: 'individual', source: 'scheduled' },
      applicationUrl: 'https://tutors.example.test/',
    });
    expect(sendFeedbackEmail).toHaveBeenCalledWith('student@example.test', expect.objectContaining({
      feedbackUrl: 'https://tutors.example.test/feedback/8/KU1',
    }));
  });

  it('keeps the local feedback URL fallback when applicationUrl is omitted', async () => {
    prepareSession();
    await editSession({ sessionId: 8, data: { ...data, session_type: 'individual', source: 'scheduled' } });
    expect(sendFeedbackEmail).toHaveBeenCalledWith('student@example.test', expect.objectContaining({
      feedbackUrl: expect.stringMatching(/^http:\/\/[^/]+:3000\/feedback\/8\/KU1$/),
    }));
  });
});

describe('session cancellation transactions', () => {
  it('returns the detail and sends cancellation email after commit', async () => {
    const { detail } = prepareSession();
    await expect(cancelSession({ sessionId: 8, message: 'Unavailable' })).resolves.toBe(detail);
    expect(detail.update).toHaveBeenCalledWith({ session_status: 'canceled' }, { transaction });
    expect(User.findOne).toHaveBeenCalledWith({ where: { ku_id: 'KU1' }, transaction });
    expectCommittedBefore(sendSessionCancelationEmail);
  });

  it('rolls back a failed cancellation without sending an email', async () => {
    const { detail } = prepareSession();
    detail.update.mockRejectedValue(failure);
    await expect(cancelSession({ sessionId: 8, message: 'Unavailable' })).rejects.toBe(failure);
    expectRollback();
    expect(sendSessionCancelationEmail).not.toHaveBeenCalled();
  });

  it('preserves the no-detail cancellation result', async () => {
    prepareSession();
    SessionDetail.findOne.mockResolvedValue(null);
    await expect(cancelSession({ sessionId: 8, message: 'Unavailable' })).resolves.toBeNull();
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(sendSessionCancelationEmail).not.toHaveBeenCalled();
  });
});

describe('semester transactions', () => {
  const input = { semesterType: 'Fall', semesterCode: 'F26', semesterYear: 2026, weeks: 16 };

  it('creates and returns a semester with unchanged fields', async () => {
    const term = { semester_id: 4 };
    Semester.create.mockResolvedValue(term);
    await expect(createSemester(input)).resolves.toBe(term);
    expect(Semester.create).toHaveBeenCalledWith({ semester_type: 'Fall', semester_code: 'F26', semester_year: 2026, weeks: 16, start_date: null }, { transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rolls back and preserves duplicate-semester error mapping', async () => {
    Semester.create.mockRejectedValue({ name: 'SequelizeUniqueConstraintError' });
    await expect(createSemester(input)).rejects.toEqual(new ConflictError('This semester already exists'));
    expectRollback();
  });

  it('rolls back unexpected creation failures', async () => {
    Semester.create.mockRejectedValue(failure);
    await expect(createSemester(input)).rejects.toBe(failure);
    expectRollback();
  });

  it('uses one transaction for deletion lookup, reference check, and destroy', async () => {
    const destroy = vi.fn();
    Semester.findByPk.mockResolvedValue({ is_current: false, destroy });
    TutorSession.count.mockResolvedValue(0);
    await deleteSemester({ semesterId: 4 });
    expect(Semester.findByPk).toHaveBeenCalledWith(4, { transaction });
    expect(TutorSession.count).toHaveBeenCalledWith({ where: { semester_id: 4 }, transaction });
    expect(destroy).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'current', 'referenced'])('preserves %s-semester deletion rejection', async (reason) => {
    const destroy = vi.fn();
    Semester.findByPk.mockResolvedValue(reason === 'missing' ? null : { is_current: reason === 'current', destroy });
    TutorSession.count.mockResolvedValue(2);
    await expect(deleteSemester({ semesterId: 4 })).rejects.toBeInstanceOf(reason === 'missing' ? NotFoundError : ValidationError);
    expectRollback();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('rolls back a failed destroy', async () => {
    Semester.findByPk.mockResolvedValue({ is_current: false, destroy: vi.fn().mockRejectedValue(failure) });
    TutorSession.count.mockResolvedValue(0);
    await expect(deleteSemester({ semesterId: 4 })).rejects.toBe(failure);
    expectRollback();
  });
});

describe('calendar action transactions', () => {
  function actionToken() {
    tokenStore.has.mockReturnValue(true);
    return jwt.sign({ sid: 8, tutor_id: 3 }, process.env.SESSION_SECRET);
  }

  it.each([acceptSessionRequest, declineSessionRequest])('commits the action before consuming its token', async (operation) => {
    const { session, detail } = prepareSession();
    const token = actionToken();
    const result = await operation({ sessionId: '8', token });
    expect(SessionDetail.findByPk).toHaveBeenCalledWith('8', { transaction });
    expect(detail.update).toHaveBeenCalledWith({ session_status: operation === acceptSessionRequest ? 'scheduled' : 'canceled' }, { transaction });
    if (operation === declineSessionRequest) {
      expect(result).toEqual({ tutorId: 3 });
      expect(TutorSession.findByPk).toHaveBeenCalledWith('8', { transaction });
      expect(session.update).toHaveBeenCalledWith({ tutor_id: null }, { transaction });
    }
    expect(tokenStore.delete).toHaveBeenCalledWith(token);
    expectCommittedBefore(tokenStore.delete);
  });

  it.each([acceptSessionRequest, declineSessionRequest])('rolls back a failed action and keeps its token', async (operation) => {
    const { detail } = prepareSession();
    detail.update.mockRejectedValue(failure);
    await expect(operation({ sessionId: '8', token: actionToken() })).rejects.toBe(failure);
    expectRollback();
    expect(tokenStore.delete).not.toHaveBeenCalled();
  });

  it.each([acceptSessionRequest, declineSessionRequest])('does not consume a token when commit fails', async (operation) => {
    prepareSession();
    transaction.commit.mockRejectedValue(failure);
    await expect(operation({ sessionId: '8', token: actionToken() })).rejects.toBe(failure);
    expect(tokenStore.delete).not.toHaveBeenCalled();
  });

  it.each([acceptSessionRequest, declineSessionRequest])('preserves missing-session rejection and its token', async (operation) => {
    await expect(operation({ sessionId: '8', token: actionToken() })).rejects.toBeInstanceOf(NotFoundError);
    expectRollback();
    expect(tokenStore.delete).not.toHaveBeenCalled();
  });
});

describe('calendar request creation transaction', () => {
  const input = { tutorId: 3, data: { ...data, course: 2, created_by: 5 }, applicationUrl: 'https://example.test' };

  function prepareRequest() {
    const result = prepareSession();
    Tutor.findByPk.mockResolvedValue({ tutor_id: 3, user_id: 6 });
    User.findByPk.mockResolvedValue({ email: 'user@example.test', first_name: 'A', last_name: 'User' });
    Course.findByPk.mockResolvedValue({ course_name: 'Calculus' });
    return result;
  }

  it('includes semester and participant reads and sends the request after commit', async () => {
    const { session } = prepareRequest();
    await expect(createSessionRequest(input)).resolves.toBe(session);
    expect(Semester.findOne).toHaveBeenCalledWith({ where: { is_current: true }, transaction });
    expect(User.findOne).toHaveBeenCalledWith({ where: { ku_id: 'KU1' }, transaction });
    expect(TutorSession.create).toHaveBeenCalledWith(expect.objectContaining({ semester_id: 4 }), { transaction });
    expect(SessionDetail.create).toHaveBeenCalledWith(expect.objectContaining({ session_status: 'pending' }), { transaction });
    expect(SessionStudent.bulkCreate).toHaveBeenCalledWith(expect.any(Array), { ignoreDuplicates: true, transaction });
    expectCommittedBefore(tokenStore.add);
    expectCommittedBefore(sendSessionRequestEmail);
  });

  it('rolls back missing-semester requests before creating records', async () => {
    Semester.findOne.mockResolvedValue(null);
    await expect(createSessionRequest(input)).rejects.toEqual(new NotFoundError('No current semester is set'));
    expectRollback();
    expect(TutorSession.create).not.toHaveBeenCalled();
  });

  it('rolls back participant failure without creating a token or sending mail', async () => {
    prepareRequest();
    SessionStudent.bulkCreate.mockRejectedValue(failure);
    await expect(createSessionRequest(input)).rejects.toBe(failure);
    expectRollback();
    expect(tokenStore.add).not.toHaveBeenCalled();
    expect(sendSessionRequestEmail).not.toHaveBeenCalled();
  });

  it('preserves post-commit request-email failure behavior', async () => {
    prepareRequest();
    const mailFailure = new Error('email unavailable');
    sendSessionRequestEmail.mockRejectedValue(mailFailure);
    await expect(createSessionRequest(input)).rejects.toBe(mailFailure);
    expectCommittedBefore(sendSessionRequestEmail);
    expect(tokenStore.add).toHaveBeenCalledOnce();
  });
});
