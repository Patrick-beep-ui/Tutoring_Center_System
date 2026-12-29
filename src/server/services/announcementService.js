import { Op } from 'sequelize';
import connection from '../connection.js';
import { sendAnnouncementEmail } from '../mail.js';
import Announcement from '../models/Announcement.js';
import Semester from '../models/Semester.js';
import User from '../models/User.js';
import { ForbiddenError, NotFoundError, ValidationError } from './errors.js';

const AUDIENCES = new Set(['all', 'students', 'tutors']);
const PRIVILEGED_ROLES = new Set(['admin', 'dev']);

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function parseOptionalSemesterId(value) {
  if (value === undefined || value === null || value === '') return null;
  const semesterId = Number(value);
  if (!isPositiveInteger(semesterId)) throw new ValidationError('semester_id must be a positive integer');
  return semesterId;
}

function parseOptionalDate(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new ValidationError(`${fieldName} must be a valid date`);
  }
  const date = new Date(value);
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (dateParts) {
    const [, year, month, day] = dateParts.map(Number);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarDate.getUTCFullYear() !== year ||
      calendarDate.getUTCMonth() + 1 !== month ||
      calendarDate.getUTCDate() !== day
    ) {
      throw new ValidationError(`${fieldName} must be a valid date`);
    }
  }
  return date;
}

async function validateSemester(semesterId, transaction) {
  if (semesterId !== undefined && semesterId !== null && !(await Semester.findByPk(semesterId, { transaction }))) {
    throw new ValidationError('Semester not found');
  }
}

function validateAnnouncementInput(data, { partial = false, publishedAt = new Date() } = {}) {
  const values = {};
  const has = (field) => Object.prototype.hasOwnProperty.call(data, field);
  if (!partial || has('title')) {
    if (typeof data.title !== 'string' || !data.title.trim() || data.title.trim().length > 150) {
      throw new ValidationError('title is required and must be at most 150 characters');
    }
    values.title = data.title.trim();
  }
  if (!partial || has('body')) {
    if (typeof data.body !== 'string' || !data.body.trim()) throw new ValidationError('body is required');
    values.body = data.body.trim();
  }
  if (!partial || has('audience')) {
    if (!AUDIENCES.has(data.audience)) throw new ValidationError('audience must be all, students, or tutors');
    values.audience = data.audience;
  }
  if (has('semester_id')) values.semester_id = parseOptionalSemesterId(data.semester_id);
  if (has('expires_at')) {
    const expires = parseOptionalDate(data.expires_at, 'expires_at');
    if (expires && expires <= publishedAt) throw new ValidationError('expires_at must be after published_at');
    values.expires_at = expires;
  }
  if (partial && Object.keys(values).length === 0) throw new ValidationError('No announcement fields were provided');
  return values;
}

function visibleAudiences(role) {
  if (PRIVILEGED_ROLES.has(role)) return ['all', 'students', 'tutors'];
  if (role === 'student') return ['all', 'students'];
  if (role === 'tutor') return ['all', 'tutors'];
  throw new ForbiddenError('Access denied');
}

function validAnnouncementId(value) {
  const id = Number(value);
  if (!isPositiveInteger(id)) throw new ValidationError('Invalid announcement id');
  return id;
}

async function sendRecipientEmails(announcement) {
  const roles = announcement.audience === 'all'
    ? ['student', 'tutor']
    : [announcement.audience === 'students' ? 'student' : 'tutor'];
  const recipients = await User.findAll({
    attributes: ['email', 'first_name'],
    where: {
      role: { [Op.in]: roles },
      email: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] },
    },
  });
  const sends = recipients
    .filter(({ email }) => typeof email === 'string' && email.trim())
    .map(({ email, first_name }) => sendAnnouncementEmail(email.trim(), {
      recipientName: first_name || 'there',
      title: announcement.title,
      body: announcement.body,
      expiresAt: announcement.expires_at,
    }));
  await Promise.allSettled(sends);
}

export async function listAnnouncements({ role, semesterId, includeExpired }) {
  const audiences = visibleAudiences(role);
  const semester = parseOptionalSemesterId(semesterId);
  const where = { audience: { [Op.in]: audiences } };
  const conditions = [];
  if (semester !== null) {
    conditions.push({ [Op.or]: [{ semester_id: semester }, { semester_id: null }] });
  }
  if (!(includeExpired === 'true' && PRIVILEGED_ROLES.has(role))) {
    conditions.push({ [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: new Date() } }] });
  }
  if (conditions.length) where[Op.and] = conditions;
  return Announcement.findAll({
    where,
    include: [
      { model: User, as: 'author', attributes: ['user_id', 'first_name', 'last_name'] },
      { model: Semester, attributes: ['semester_id', 'semester_type', 'semester_code', 'semester_year'] },
    ],
    order: [['published_at', 'DESC'], ['announcement_id', 'DESC']],
  });
}

export async function createAnnouncement({ data, authorId }) {
  const announcement = await connection.transaction(async (transaction) => {
    const values = validateAnnouncementInput(data || {});
    await validateSemester(values.semester_id, transaction);
    return Announcement.create({ ...values, author_id: authorId }, { transaction });
  });
  try {
    await sendRecipientEmails(announcement);
  } catch (error) {
    console.error('Announcement email delivery failed:', error);
  }
  return announcement;
}

export async function updateAnnouncement({ announcementId, data }) {
  const id = validAnnouncementId(announcementId);
  return connection.transaction(async (transaction) => {
    const announcement = await Announcement.findByPk(id, { transaction });
    if (!announcement) throw new NotFoundError('Announcement not found');
    const values = validateAnnouncementInput(data || {}, {
      partial: true,
      publishedAt: announcement.published_at,
    });
    await validateSemester(values.semester_id, transaction);
    await announcement.update(values, { transaction });
    return announcement;
  });
}

export async function deleteAnnouncement({ announcementId }) {
  const id = validAnnouncementId(announcementId);
  await connection.transaction(async (transaction) => {
    const deleted = await Announcement.destroy({ where: { announcement_id: id }, transaction });
    if (!deleted) throw new NotFoundError('Announcement not found');
  });
}
