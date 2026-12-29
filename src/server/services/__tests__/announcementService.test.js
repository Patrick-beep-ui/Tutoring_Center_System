// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Op } from 'sequelize';

vi.mock('../../connection.js', () => ({ default: { transaction: vi.fn() } }));
vi.mock('../../models/Announcement.js', () => ({ default: { findAll: vi.fn(), findByPk: vi.fn(), create: vi.fn(), destroy: vi.fn() } }));
vi.mock('../../models/Semester.js', () => ({ default: { findByPk: vi.fn() } }));
vi.mock('../../models/User.js', () => ({ default: { findAll: vi.fn() } }));
vi.mock('../../mail.js', () => ({ sendAnnouncementEmail: vi.fn() }));

import connection from '../../connection.js';
import Announcement from '../../models/Announcement.js';
import Semester from '../../models/Semester.js';
import User from '../../models/User.js';
import { sendAnnouncementEmail } from '../../mail.js';
import { listAnnouncements, createAnnouncement, updateAnnouncement, deleteAnnouncement } from '../announcementService.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.js';

const now = new Date('2026-12-28T12:00:00Z');
const data = { title: ' Campus update ', body: ' Details ', audience: 'all' };
let transaction;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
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
  User.findAll.mockResolvedValue([]);
  Semester.findByPk.mockResolvedValue({ semester_id: 3 });
  Announcement.create.mockImplementation(async (values) => ({ announcement_id: 1, ...values }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function expectRollback() {
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
}

describe('announcement visibility', () => {
  it.each([
    ['student', ['all', 'students']],
    ['tutor', ['all', 'tutors']],
    ['admin', ['all', 'students', 'tutors']],
    ['dev', ['all', 'students', 'tutors']],
  ])('preserves audience and default expiration filtering for %s', async (role, audiences) => {
    const rows = [{ announcement_id: 1 }];
    Announcement.findAll.mockResolvedValue(rows);
    await expect(listAnnouncements({ role, semesterId: '3' })).resolves.toBe(rows);
    const options = Announcement.findAll.mock.calls[0][0];
    expect(options.where).toEqual({
      audience: { [Op.in]: audiences },
      [Op.and]: [
        { [Op.or]: [{ semester_id: 3 }, { semester_id: null }] },
        { [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }] },
      ],
    });
    expect(options.order).toEqual([['published_at', 'DESC'], ['announcement_id', 'DESC']]);
    expect(options.include).toHaveLength(2);
    expect(connection.transaction).not.toHaveBeenCalled();
  });

  it.each(['admin', 'dev'])('allows %s to explicitly include expired announcements', async (role) => {
    await listAnnouncements({ role, includeExpired: 'true' });
    expect(Announcement.findAll.mock.calls[0][0].where[Op.and]).toBeUndefined();
  });

  it.each(['student', 'tutor'])('does not let %s bypass expiration filtering', async (role) => {
    await listAnnouncements({ role, includeExpired: 'true' });
    expect(Announcement.findAll.mock.calls[0][0].where[Op.and]).toEqual([
      { [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }] },
    ]);
  });

  it('rejects unsupported roles before querying', async () => {
    await expect(listAnnouncements({ role: 'guest' })).rejects.toEqual(new ForbiddenError('Access denied'));
    expect(Announcement.findAll).not.toHaveBeenCalled();
  });

  it('rejects an invalid semester filter', async () => {
    await expect(listAnnouncements({ role: 'admin', semesterId: '-1' })).rejects.toEqual(new ValidationError('semester_id must be a positive integer'));
    expect(Announcement.findAll).not.toHaveBeenCalled();
  });
});

describe('announcement creation', () => {
  it.each([
    ['all', ['student', 'tutor']],
    ['students', ['student']],
    ['tutors', ['tutor']],
  ])('commits before querying and emailing %s recipients', async (audience, roles) => {
    User.findAll.mockResolvedValue([
      { email: ' person@example.test ', first_name: 'Person' },
      { email: 'second@example.test', first_name: '' },
      { email: ' ' }, { email: null },
    ]);
    const result = await createAnnouncement({ authorId: 7, data: { ...data, audience, semester_id: '3', author_id: 999 } });
    expect(Announcement.create).toHaveBeenCalledWith({ title: 'Campus update', body: 'Details', audience, semester_id: 3, author_id: 7 }, { transaction });
    expect(Semester.findByPk).toHaveBeenCalledWith(3, { transaction });
    expect(result).toEqual({ announcement_id: 1, title: 'Campus update', body: 'Details', audience, semester_id: 3, author_id: 7 });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(transaction.rollback).not.toHaveBeenCalled();
    expect(transaction.commit.mock.invocationCallOrder[0]).toBeLessThan(User.findAll.mock.invocationCallOrder[0]);
    expect(transaction.commit.mock.invocationCallOrder[0]).toBeLessThan(sendAnnouncementEmail.mock.invocationCallOrder[0]);
    expect(User.findAll.mock.calls[0][0].where.role[Op.in]).toEqual(roles);
    expect(sendAnnouncementEmail).toHaveBeenCalledTimes(2);
    expect(sendAnnouncementEmail).toHaveBeenCalledWith('second@example.test', expect.objectContaining({ recipientName: 'there' }));
  });

  it.each([
    [{ title: '' }, 'title is required and must be at most 150 characters'],
    [{ title: 'a'.repeat(151) }, 'title is required and must be at most 150 characters'],
    [{ body: ' ' }, 'body is required'],
    [{ audience: 'unknown' }, 'audience must be all, students, or tutors'],
    [{ semester_id: 0 }, 'semester_id must be a positive integer'],
    [{ expires_at: 'not a date' }, 'expires_at must be a valid date'],
    [{ expires_at: '2027-02-30' }, 'expires_at must be a valid date'],
    [{ expires_at: '2026-12-28T12:00:00Z' }, 'expires_at must be after published_at'],
  ])('rejects invalid input %j before writing or emailing', async (invalid, message) => {
    await expect(createAnnouncement({ authorId: 7, data: { ...data, ...invalid } })).rejects.toEqual(new ValidationError(message));
    expectRollback();
    expect(Announcement.create).not.toHaveBeenCalled();
    expect(User.findAll).not.toHaveBeenCalled();
    expect(sendAnnouncementEmail).not.toHaveBeenCalled();
  });

  it('rejects a missing semester inside the transaction', async () => {
    Semester.findByPk.mockResolvedValue(null);
    await expect(createAnnouncement({ authorId: 7, data: { ...data, semester_id: 3 } })).rejects.toEqual(new ValidationError('Semester not found'));
    expectRollback();
    expect(Announcement.create).not.toHaveBeenCalled();
    expect(User.findAll).not.toHaveBeenCalled();
  });

  it.each(['write', 'commit'])('does not email when the %s fails', async (stage) => {
    const failure = new Error('database failure');
    (stage === 'write' ? Announcement.create : transaction.commit).mockRejectedValue(failure);
    await expect(createAnnouncement({ authorId: 7, data })).rejects.toBe(failure);
    if (stage === 'write') expectRollback();
    expect(User.findAll).not.toHaveBeenCalled();
    expect(sendAnnouncementEmail).not.toHaveBeenCalled();
  });

  it.each(['recipient lookup', 'delivery'])('keeps creation successful after %s failure', async (stage) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    if (stage === 'recipient lookup') {
      User.findAll.mockRejectedValue(new Error('lookup failed'));
    } else {
      User.findAll.mockResolvedValue([{ email: 'person@example.test' }]);
      sendAnnouncementEmail.mockRejectedValue(new Error('delivery failed'));
    }
    await expect(createAnnouncement({ authorId: 7, data })).resolves.toMatchObject({ announcement_id: 1 });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(transaction.rollback).not.toHaveBeenCalled();
  });
});

describe('announcement updates', () => {
  function existing() {
    const record = { announcement_id: 1, published_at: new Date('2026-01-01'), update: vi.fn() };
    Announcement.findByPk.mockResolvedValue(record);
    return record;
  }

  it('updates only provided fields and compares expiration to original publication', async () => {
    const record = existing();
    const result = await updateAnnouncement({ announcementId: '1', data: { title: ' Revised ', semester_id: '3', expires_at: '2026-02-01', author_id: 999 } });
    expect(result).toBe(record);
    expect(Announcement.findByPk).toHaveBeenCalledWith(1, { transaction });
    expect(Semester.findByPk).toHaveBeenCalledWith(3, { transaction });
    expect(record.update).toHaveBeenCalledWith({ title: 'Revised', semester_id: 3, expires_at: new Date('2026-02-01') }, { transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(User.findAll).not.toHaveBeenCalled();
    expect(sendAnnouncementEmail).not.toHaveBeenCalled();
  });

  it('allows clearing optional fields', async () => {
    const record = existing();
    await updateAnnouncement({ announcementId: 1, data: { semester_id: '', expires_at: null } });
    expect(record.update).toHaveBeenCalledWith({ semester_id: null, expires_at: null }, { transaction });
    expect(Semester.findByPk).not.toHaveBeenCalled();
  });

  it.each([
    [{}, 'No announcement fields were provided'],
    [{ expires_at: '2025-12-31' }, 'expires_at must be after published_at'],
    [{ audience: 'bad' }, 'audience must be all, students, or tutors'],
  ])('rolls back invalid updates %j', async (invalid, message) => {
    const record = existing();
    await expect(updateAnnouncement({ announcementId: 1, data: invalid })).rejects.toEqual(new ValidationError(message));
    expectRollback();
    expect(record.update).not.toHaveBeenCalled();
  });

  it('rolls back a missing semester on update', async () => {
    const record = existing();
    Semester.findByPk.mockResolvedValue(null);
    await expect(updateAnnouncement({ announcementId: 1, data: { semester_id: 3 } })).rejects.toEqual(new ValidationError('Semester not found'));
    expectRollback();
    expect(record.update).not.toHaveBeenCalled();
  });

  it('rolls back a persistence failure', async () => {
    const record = existing();
    const failure = new Error('update failed');
    record.update.mockRejectedValue(failure);
    await expect(updateAnnouncement({ announcementId: 1, data: { title: 'Revised' } })).rejects.toBe(failure);
    expectRollback();
  });
});

describe('announcement deletion and missing records', () => {
  it('commits deletion and returns no result', async () => {
    Announcement.destroy.mockResolvedValue(1);
    await expect(deleteAnnouncement({ announcementId: '1' })).resolves.toBeUndefined();
    expect(Announcement.destroy).toHaveBeenCalledWith({ where: { announcement_id: 1 }, transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
    expect(sendAnnouncementEmail).not.toHaveBeenCalled();
  });

  it('rolls back failed deletion', async () => {
    const failure = new Error('delete failed');
    Announcement.destroy.mockRejectedValue(failure);
    await expect(deleteAnnouncement({ announcementId: 1 })).rejects.toBe(failure);
    expectRollback();
  });

  it.each([updateAnnouncement, deleteAnnouncement])('rejects a missing record', async (operation) => {
    await expect(operation({ announcementId: 1, data: {} })).rejects.toEqual(new NotFoundError('Announcement not found'));
    expectRollback();
  });

  it.each([updateAnnouncement, deleteAnnouncement])('rejects invalid IDs before database access', async (operation) => {
    await expect(operation({ announcementId: 'invalid', data: {} })).rejects.toEqual(new ValidationError('Invalid announcement id'));
    expect(connection.transaction).not.toHaveBeenCalled();
  });
});
