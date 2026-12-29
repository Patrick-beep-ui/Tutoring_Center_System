import { QueryTypes } from 'sequelize';
import jwt from 'jsonwebtoken';
import connection from '../connection.js';
import SessionDetail from '../models/SessionDetail.js';
import SessionStudent from '../models/SessionStudent.js';
import TutorSession from '../models/TutorSession.js';
import Tutor from '../models/Tutor.js';
import User from '../models/User.js';
import Course from '../models/Course.js';
import Semester from '../models/Semester.js';
import { sendSessionCancelationEmail, sendSessionRequestEmail } from '../mail.js';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { resolveSessionStudents } from '../utils/sessionStudents.js';
import { tokenStore } from '../utils/tokenStore.js';
import { ForbiddenError, NotFoundError, ValidationError } from './errors.js';

function parsePositiveInteger(value, message) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new ValidationError(message);
  return parsed;
}

function resolveParticipants(data) {
  const sessionType = data.session_type || 'individual';
  const participants = resolveSessionStudents({
    sessionType,
    studentIds: data.student_ids,
    studentId: data.student_id,
    fallbackStudentId: data.created_by,
  });
  if (participants.error) throw new ValidationError(participants.error);
  return { sessionType, studentIds: participants.studentIds };
}

async function createParticipants(sessionId, studentIds, students, transaction) {
  if (studentIds.length === 0) return;

  const feedbackByStudent = new Map(
    Array.isArray(students)
      ? students.filter((student) => student.student_id).map((student) => [student.student_id, student.feedback || null])
      : [],
  );
  const participants = await Promise.all(studentIds.map(async (studentId) => {
    const user = await User.findOne({ where: { ku_id: studentId }, transaction });
    return {
      session_id: sessionId,
      student_id: studentId,
      user_id: user?.user_id || null,
      feedback: feedbackByStudent.get(studentId) || null,
    };
  }));
  await SessionStudent.bulkCreate(participants, { ignoreDuplicates: true, transaction });
}

export async function getSessionsByTutor({ tutorId, semesterId }) {
  const sanitizedTutorId = sanitizeUserInput(tutorId);
  parsePositiveInteger(sanitizedTutorId, 'Invalid tutor ID');
  const resolvedSemesterId = await resolveSemesterId(semesterId);

  return connection.query(
    `SELECT s.session_id as 'session_id', c.course_name as 'course_name',
            CONCAT(student.first_name, ' ', student.last_name) as 'scheduled_by',
            sd.session_time as 'session_time',
            FORMAT(s.session_totalhours, 0) as 'session_duration',
            s.session_date as 'session_date', sd.session_status as 'session_status',
            CONCAT(u.first_name, ' ', u.last_name) as 'tutor', sd.createdBy as 'student_id'
     FROM sessions s JOIN tutors t on s.tutor_id = t.tutor_id
     JOIN users u ON u.user_id = t.user_id JOIN courses c ON s.course_id = c.course_id
     JOIN session_details sd ON s.session_id = sd.session_id JOIN users student ON student.user_id = sd.createdBy
     WHERE t.tutor_id = :tutor_id AND sd.session_status = 'scheduled' AND s.semester_id = :semester_id
     GROUP BY session_id, course_name, scheduled_by, session_time, session_duration, session_date, session_status, tutor, sd.createdBy`,
    { type: QueryTypes.SELECT, replacements: { tutor_id: sanitizedTutorId, semester_id: resolvedSemesterId } },
  );
}

export async function createSessionRequest({ tutorId, data, applicationUrl }) {
  const parsedTutorId = parsePositiveInteger(tutorId, 'Invalid tutor ID');
  const { sessionType, studentIds } = resolveParticipants(data);
  const session = await connection.transaction(async (transaction) => {
    const currentSemester = await Semester.findOne({ where: { is_current: true }, transaction });
    if (!currentSemester) throw new NotFoundError('No current semester is set');
    const createdSession = await TutorSession.create({
      tutor_id: parsedTutorId,
      student_id: studentIds[0] || data.student_id,
      course_id: data.course,
      semester_id: currentSemester.semester_id,
      session_date: data.session_date,
      session_totalhours: data.session_hours,
      topics: data.session_topics,
    }, { transaction });
    await SessionDetail.create({
      session_id: createdSession.session_id,
      session_time: data.session_time,
      session_status: 'pending',
      session_type: sessionType,
      createdBy: data.created_by,
      createdAt: new Date(),
      updatedAt: new Date(),
    }, { transaction });
    await createParticipants(createdSession.session_id, studentIds, data.students, transaction);
    return createdSession;
  });

  const [tutor, student, course] = await Promise.all([
    Tutor.findByPk(parsedTutorId),
    User.findByPk(data.created_by),
    Course.findByPk(data.course, { attributes: ['course_name'] }),
  ]);
  if (!tutor || !student || !course) throw new NotFoundError('Tutor, student, or course not found');

  const tutorUser = await User.findByPk(tutor.user_id);
  if (!tutorUser) throw new NotFoundError('Tutor user not found');
  if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is not configured');

  const token = jwt.sign({ sid: session.session_id, tutor_id: tutor.tutor_id }, process.env.SESSION_SECRET, { expiresIn: '7d' });
  tokenStore.add(token);
  await sendSessionRequestEmail(tutorUser.email, {
    tutorName: `${tutorUser.first_name} ${tutorUser.last_name}`,
    studentName: `${student.first_name} ${student.last_name}`,
    courseName: course.course_name,
    date: data.session_date,
    time: data.session_time,
    hours: data.session_hours,
    topics: data.session_topics,
    acceptUrl: `${applicationUrl}/api/calendar-session/accept/${session.session_id}?token=${token}`,
    declineUrl: `${applicationUrl}/api/calendar-session/decline/${session.session_id}?token=${token}`,
  });
  return session;
}

function verifyActionToken(sessionId, token) {
  if (!token) throw new ValidationError('Missing token');
  if (!tokenStore.has(token)) throw new ForbiddenError('Token already used or invalid');
  const decoded = jwt.verify(token, process.env.SESSION_SECRET);
  if (decoded.sid !== parsePositiveInteger(sessionId, 'Invalid session ID')) {
    throw new ForbiddenError('Token does not match session');
  }
  return token;
}

export async function acceptSessionRequest({ sessionId, token }) {
  const validToken = verifyActionToken(sessionId, token);
  await connection.transaction(async (transaction) => {
    const session = await SessionDetail.findByPk(sessionId, { transaction });
    if (!session) throw new NotFoundError('Session not found');
    await session.update({ session_status: 'scheduled' }, { transaction });
  });
  tokenStore.delete(validToken);
}

export async function declineSessionRequest({ sessionId, token }) {
  const validToken = verifyActionToken(sessionId, token);
  const tutorId = await connection.transaction(async (transaction) => {
    const [session, detail] = await Promise.all([
      TutorSession.findByPk(sessionId, { transaction }),
      SessionDetail.findByPk(sessionId, { transaction }),
    ]);
    if (!session || !detail) throw new NotFoundError('Session not found');
    const tutorId = session.tutor_id;
    await session.update({ tutor_id: null }, { transaction });
    await detail.update({ session_status: 'canceled' }, { transaction });
    return tutorId;
  });
  tokenStore.delete(validToken);
  return { tutorId };
}

export async function sendDeclineJustification({ sessionId, message, tutorName }) {
  if (typeof message !== 'string' || !message.trim()) throw new ValidationError('Message cannot be empty.');
  const [session, detail] = await Promise.all([TutorSession.findByPk(sessionId), SessionDetail.findByPk(sessionId)]);
  if (!session || !detail) throw new NotFoundError('Session not found.');
  const [student, course] = await Promise.all([
    User.findOne({ where: { ku_id: session.student_id } }),
    Course.findOne({ where: { course_id: session.course_id } }),
  ]);
  if (!student || !course) throw new NotFoundError('Student or course not found');
  await sendSessionCancelationEmail(student.email, {
    tutorName: String(tutorName || ''),
    studentName: `${student.first_name} ${student.last_name}`,
    courseName: course.course_name,
    date: new Date(session.session_date).toLocaleDateString('en-US', { timeZone: 'UTC' }),
    time: detail.session_time,
    cancellationNote: message,
  });
}
