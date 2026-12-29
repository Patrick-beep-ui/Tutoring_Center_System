import connection from '../connection.js';
import { QueryTypes } from 'sequelize';
import Comment from '../models/Comment.js';
import Course from '../models/Course.js';
import SessionDetail from '../models/SessionDetail.js';
import SessionFeedback from '../models/SessionFeedback.js';
import SessionStudent from '../models/SessionStudent.js';
import Semester from '../models/Semester.js';
import Tutor from '../models/Tutor.js';
import TutorSession from '../models/TutorSession.js';
import User from '../models/User.js';
import { sendFeedbackEmail, sendSessionCancelationEmail, sendSessionReassignedFromEmail, sendSessionReassignedToEmail } from '../mail.js';
import moment from 'moment';
import os from 'os';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { resolveSessionStudents } from '../utils/sessionStudents.js';
import { NotFoundError, ValidationError } from './errors.js';

function validateInteger(value, message) {
  const sanitized = sanitizeUserInput(value);
  if (!Number.isInteger(Number(sanitized))) throw new ValidationError(message);
  return sanitized;
}

function resolveParticipants(data, fallbackStudentId) {
  const sessionType = data.session_type || 'individual';
  const participants = resolveSessionStudents({ sessionType, studentIds: data.student_ids, students: data.students, studentId: data.student_id, fallbackStudentId });
  if (participants.error) throw new ValidationError(participants.error);
  return { sessionType, studentIds: participants.studentIds };
}

function feedbackMap(students) {
  return new Map(Array.isArray(students) ? students.filter((student) => student.student_id).map((student) => [student.student_id, student.feedback || null]) : []);
}

async function getParticipantRows(sessionId, studentIds, feedbackByStudent, defaultFeedback = null, transaction) {
  return Promise.all(studentIds.map(async (studentId) => {
    const user = await User.findOne({ where: { ku_id: studentId }, transaction });
    return { session_id: sessionId, student_id: studentId, user_id: user?.user_id || null, feedback: feedbackByStudent.has(studentId) ? feedbackByStudent.get(studentId) : defaultFeedback };
  }));
}

export async function cancelSession({ sessionId, message }) {
  const { sessionDetail, session, student } = await connection.transaction(async (transaction) => {
    const [sessionDetail, session] = await Promise.all([
      SessionDetail.findOne({ where: { session_id: sessionId }, transaction }),
      TutorSession.findOne({ where: { session_id: sessionId }, transaction }),
    ]);
    if (!session) throw new NotFoundError('Session not found');

    const student = await User.findOne({ where: { ku_id: session.student_id }, transaction });
    if (sessionDetail) await sessionDetail.update({ session_status: 'canceled' }, { transaction });
    return { sessionDetail, session, student };
  });

  if (message?.trim() && student && sessionDetail) {
    const [course, tutor] = await Promise.all([
      Course.findOne({ where: { course_id: session.course_id } }),
      User.findOne({ where: { user_id: session.tutor_id } }),
    ]);
    if (course && tutor) {
      try {
        await sendSessionCancelationEmail(student.email, {
          tutorName: `${tutor.first_name} ${tutor.last_name}`,
          studentName: `${student.first_name} ${student.last_name}`,
          courseName: course.course_name,
          date: moment(session.session_date).format('MMMM D, YYYY'),
          time: moment(sessionDetail.session_time, 'HH:mm:ss').format('h:mm A'),
          cancellationNote: message,
        });
      } catch (error) {
        console.error('Cancellation email failed (non-blocking):', error.message);
      }
    }
  }

  return sessionDetail;
}

export async function deleteSession({ sessionId }) {
  const transaction = await connection.transaction();
  try {
    const detailsDeleted = await SessionDetail.destroy({ where: { session_id: sessionId }, transaction });
    await Comment.destroy({ where: { session_id: sessionId }, transaction });
    await SessionFeedback.destroy({ where: { session_id: sessionId }, transaction });
    const sessionDeleted = await TutorSession.destroy({ where: { session_id: sessionId }, transaction });
    if (!sessionDeleted) {
      await transaction.rollback();
      throw new NotFoundError('Session not found');
    }
    await transaction.commit();
    return { detailsDeleted };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

export async function getSessions({ semesterId }) {
  const semester_id = await resolveSemesterId(semesterId);
  return connection.query(`
    SELECT s.session_id AS 'session_id', ANY_VALUE(CONCAT(tutor.first_name, ' ', tutor.last_name)) AS 'tutor_name', ANY_VALUE(m.major_name) AS 'tutor_major', ANY_VALUE(s.student_id) AS 'student_id', ANY_VALUE(CONCAT(student.first_name, ' ', student.last_name)) AS 'student_name', ANY_VALUE(c.course_name) AS 'course_name', ANY_VALUE(s.session_totalhours) AS 'total_hours', ANY_VALUE(t.tutor_id) AS 'tutor_id', ANY_VALUE(CONCAT(TIME_FORMAT(sd.session_time, '%h:%i %p'), ' - ', TIME_FORMAT(ADDTIME(sd.session_time, SEC_TO_TIME(s.session_totalhours * 3600)), '%h:%i %p'))) AS 'session_duration', ANY_VALUE(s.session_date) AS 'session_date', ANY_VALUE(sd.session_status) AS 'session_status', ANY_VALUE(sd.session_type) AS 'session_type', ANY_VALUE(WEEK(s.session_date, 1) - WEEK(semester.start_date, 1) + 1) AS 'week_number', ANY_VALUE(s.topics) AS 'session_topics', ANY_VALUE(s.feedback) AS 'session_feedback', IFNULL(MAX(fe.rating), 0) AS 'rating'
    FROM sessions s JOIN session_details sd ON s.session_id = sd.session_id JOIN tutors t ON s.tutor_id = t.tutor_id JOIN users tutor ON tutor.user_id = t.user_id LEFT JOIN majors m ON m.major_id = tutor.major_id JOIN users student ON student.ku_id = s.student_id JOIN courses c ON s.course_id = c.course_id JOIN semester semester ON semester.semester_id = s.semester_id LEFT JOIN session_feedback as fe ON s.session_id = fe.session_id
    WHERE s.semester_id = :semester_id GROUP BY s.session_id ORDER BY week_number, session_date;`, { type: QueryTypes.SELECT, replacements: { semester_id } });
}

export async function getSessionsByTutor({ tutorId, semesterId }) {
  const id = validateInteger(tutorId, 'Invalid tutor ID');
  const semester_id = await resolveSemesterId(semesterId);
  return connection.query(`SELECT s.session_id as 'session_id', CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', s.student_id as 'student', c.course_name as 'course_name', s.session_totalhours as 'total_hours', s.session_date as 'session_date' FROM sessions s JOIN tutors t on s.tutor_id = t.tutor_id JOIN users u ON u.user_id = t.user_id JOIN courses c ON s.course_id = c.course_id WHERE t.tutor_id = :id AND s.semester_id = :semester_id GROUP BY session_id, tutor_name, student, total_hours ORDER BY course_name;`, { type: QueryTypes.SELECT, replacements: { id, semester_id } });
}

export async function getSessionsByTutorCourse({ tutorId, courseId, semesterId }) {
  const tutor_id = validateInteger(tutorId, 'Invalid tutor ID or course ID');
  const course_id = validateInteger(courseId, 'Invalid tutor ID or course ID');
  const semester_id = await resolveSemesterId(semesterId);
  return connection.query(`SELECT s.session_id as 'session_id', CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', s.student_id as 'student', c.course_name as 'course_name', s.session_totalhours as 'total_hours', s.session_date as 'session_date' FROM sessions s JOIN tutors t on s.tutor_id = t.tutor_id JOIN users u ON u.user_id = t.user_id JOIN courses c ON s.course_id = c.course_id JOIN session_details sd ON s.session_id = sd.session_id WHERE t.tutor_id = :tutor_id AND s.course_id = :course_id AND sd.session_status = 'completed' AND s.semester_id = :semester_id GROUP BY session_id, tutor_name, student, total_hours ORDER BY course_name;`, { type: QueryTypes.SELECT, replacements: { tutor_id, course_id, semester_id } });
}

export async function getTutorSessionById({ sessionId }) {
  const session_id = validateInteger(sessionId, 'Invalid session ID');
  const sessionElement = await TutorSession.findOne({ where: { session_id } });
  const student = await User.findOne({ where: { ku_id: sessionElement.student_id } });
  const session = await connection.query(`SELECT s.session_id as 'session_id', c.course_name as 'course_name', c.course_id as 'course_id', CONCAT(u.first_name, ' ', u.last_name) as 'scheduled_by', sd.session_time as 'session_time', FORMAT(s.session_totalhours, 0) as 'session_durarion', s.session_date as 'session_date', sd.session_status as 'session_status', sd.session_type as 'session_type', s.topics as 'session_topics', s.feedback as 'session_feedback' FROM sessions s JOIN tutors t on s.tutor_id = t.tutor_id JOIN courses c ON s.course_id = c.course_id JOIN session_details sd ON s.session_id = sd.session_id JOIN users u ON u.user_id = sd.createdBy WHERE s.session_id = :session_id GROUP BY session_id, course_name, scheduled_by, session_time, session_date, session_status, session_type, session_topics, course_id;`, { type: QueryTypes.SELECT, replacements: { session_id } });
  const participants = await SessionStudent.findAll({ where: { session_id } });
  const students = participants.length > 0 ? await Promise.all(participants.map(async (participant) => {
    const user = await User.findOne({ where: { ku_id: participant.student_id } });
    return { student_ku_id: participant.student_id, student_name: user ? `${user.first_name} ${user.last_name}` : undefined, feedback: participant.feedback };
  })) : sessionElement.student_id ? [{ student_ku_id: sessionElement.student_id, student_name: student ? `${student.first_name} ${student.last_name}` : undefined, feedback: sessionElement.feedback }] : [];
  return { session, studentInfo: student ? { student_name: `${student.first_name} ${student.last_name}`, student_ku_id: student.ku_id } : { student_ku_id: sessionElement.student_id }, students };
}

export async function getSessionDetails({ sessionId }) {
  const session_id = validateInteger(sessionId, 'Invalid session ID');
  const session = await connection.query(`SELECT CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', c.course_name as 'course_name', s.session_date as 'session_date', s.student_id as 'student_id', FORMAT(s.session_totalhours, 0) as 'session_hours', s.feedback as 'session_feedback', sd.session_time as 'session_time', su.user_id AS 'student_user_id', u.user_id as 'tutor_id', CONCAT(su.first_name, ' ', su.last_name) AS 'student_name', s.topics as 'session_topics', sd.session_type as 'session_type' FROM sessions s LEFT JOIN session_details sd ON s.session_id = sd.session_id JOIN courses c ON s.course_id = c.course_id JOIN tutors t ON s.tutor_id = t.tutor_id JOIN users u ON u.user_id = t.user_id LEFT JOIN users su ON su.ku_id = s.student_id WHERE s.session_id = :session_id GROUP BY tutor_name, course_name, session_date, student_id, session_hours, session_time, student_user_id, student_name, session_status, session_type, session_topics, tutor_id;`, { type: QueryTypes.SELECT, replacements: { session_id } });
  const participants = await SessionStudent.findAll({ where: { session_id } });
  const students = participants.length > 0 ? await Promise.all(participants.map(async (participant) => {
    const user = await User.findOne({ where: { ku_id: participant.student_id } });
    return { student_id: participant.student_id, student_ku_id: participant.student_id, student_name: user ? `${user.first_name} ${user.last_name}` : undefined, student_user_id: user?.user_id || null, feedback: participant.feedback };
  })) : session.length > 0 && session[0].student_id ? [{ student_id: session[0].student_id, student_ku_id: session[0].student_id, student_name: session[0].student_name, student_user_id: session[0].student_user_id || null, feedback: session[0].session_feedback }] : [];
  return { session, students };
}

export async function getScheduledSessionsCount({ tutorId, semesterId }) {
  const semester_id = await resolveSemesterId(semesterId);
  return SessionDetail.count({ distinct: true, col: 'session_id', include: [{ model: TutorSession, where: { tutor_id: tutorId, semester_id } }], where: { session_status: 'scheduled' } });
}

export async function getScheduledSessionsItems({ tutorId, semesterId }) {
  const id = validateInteger(tutorId, 'Invalid tutor ID');
  const semester_id = await resolveSemesterId(semesterId);
  return connection.query(`SELECT s.session_id as 'session_id', CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', s.student_id as 'student', c.course_name as 'course_name', s.session_totalhours as 'total_hours', s.session_date as 'session_date' FROM sessions s JOIN tutors t on s.tutor_id = t.tutor_id JOIN users u ON u.user_id = t.user_id JOIN courses c ON s.course_id = c.course_id JOIN session_details sd ON s.session_id = sd.session_id WHERE t.tutor_id = :id AND sd.session_status = 'scheduled' AND s.semester_id = :semester_id GROUP BY session_id, tutor_name, student, total_hours ORDER BY course_name;`, { type: QueryTypes.SELECT, replacements: { id, semester_id } });
}

export async function addSession({ tutorId, courseId, data }) {
  return connection.transaction(async (transaction) => {
    const currentSemester = await Semester.findOne({ where: { is_current: true }, transaction });
    const { sessionType, studentIds } = resolveParticipants(data);
    const session = await TutorSession.create({ tutor_id: tutorId, student_id: studentIds[0] || null, course_id: courseId, semester_id: currentSemester?.semester_id || null, session_date: data.session_date, session_totalhours: data.session_hours, feedback: data.feedback, topics: data.session_topics }, { transaction });
    await SessionDetail.create({ session_id: session.session_id, session_time: data.session_time, session_status: 'completed', session_type: sessionType, createdBy: tutorId, createdAt: new Date(), updatedAt: new Date() }, { transaction });
    if (studentIds.length > 0) await SessionStudent.bulkCreate(await getParticipantRows(session.session_id, studentIds, feedbackMap(data.students), data.feedback || null, transaction), { ignoreDuplicates: true, transaction });
    return TutorSession.findAll({ transaction });
  });
}

export async function editSession({ sessionId, data, applicationUrl }) {
  const { session_date, session_hours, feedback, session_time, topics, source, tutor_id: newTutorId, student_id: newStudentId, course_id: newCourseId } = data;
  const { session, oldTutorId, tutorChanged } = await connection.transaction(async (transaction) => {
    const session = await TutorSession.findOne({ where: { session_id: sessionId }, transaction });
    if (!session) throw new NotFoundError('Session not found');
    const oldTutorId = session.tutor_id;
    const tutorChanged = newTutorId && Number(newTutorId) !== Number(oldTutorId);
    const { sessionType, studentIds } = resolveParticipants(data, newStudentId);
    await session.update({ session_date, session_totalhours: session_hours, feedback: sessionType === 'individual' ? (data.students?.[0]?.feedback ?? feedback) : null, topics, ...(newTutorId && { tutor_id: newTutorId }), ...(newStudentId && { student_id: newStudentId }), ...(newCourseId && { course_id: newCourseId }) }, { transaction });
    const detail = await SessionDetail.findOne({ where: { session_id: sessionId }, transaction });
    await detail.update({ session_status: 'completed', session_time, updatedAt: new Date(), ...(data.session_type && { session_type: data.session_type }) }, { transaction });
    await SessionStudent.destroy({ where: { session_id: sessionId }, transaction });
    if (sessionType === 'group') await SessionStudent.bulkCreate(await getParticipantRows(sessionId, studentIds, feedbackMap(data.students), null, transaction), { ignoreDuplicates: false, transaction });
    await session.update({ student_id: studentIds[0] }, { transaction });
    return { session, oldTutorId, tutorChanged };
  });

  const student = await User.findOne({ where: { ku_id: session.student_id } });
  if (source === 'scheduled') {
    const [participants, tutor, course] = await Promise.all([SessionStudent.findAll({ where: { session_id: sessionId } }), User.findOne({ where: { user_id: session.tutor_id } }), Course.findOne({ where: { course_id: session.course_id } })]);
    const recipients = participants.length ? await Promise.all(participants.map((participant) => User.findOne({ where: { ku_id: participant.student_id } }))) : [student];
    const feedbackBaseUrl = applicationUrl?.replace(/\/+$/, '') || `http://${getLocalIPAddress()}:3000`;
    for (const recipient of recipients) {
      if (!recipient?.email) continue;
      try {
        await sendFeedbackEmail(recipient.email, { tutorName: tutor ? `${tutor.first_name} ${tutor.last_name}` : 'Tutor', studentName: `${recipient.first_name} ${recipient.last_name}`, courseName: course ? course.course_name : 'N/A', topics: session.topics, date: new Date(session.session_date).toLocaleDateString('en-US', { timeZone: 'UTC' }), time: session_time, duration: session_hours || session.session_totalhours, feedbackUrl: `${feedbackBaseUrl}/feedback/${session.session_id}/${recipient.ku_id}` });
      } catch (error) { console.error('Feedback email failed (non-blocking):', error.message); }
    }
  }
  if (tutorChanged) {
    const [oldTutor, newTutor] = await Promise.all([Tutor.findByPk(oldTutorId), Tutor.findByPk(newTutorId)]);
    if (oldTutor && newTutor) {
      const [oldUser, newUser, course] = await Promise.all([User.findByPk(oldTutor.user_id), User.findByPk(newTutor.user_id), Course.findByPk(newCourseId || session.course_id)]);
      const emailData = { courseName: course ? course.course_name : 'N/A', studentName: student ? `${student.first_name} ${student.last_name}` : session.student_id, date: moment(session_date || session.session_date).format('MMMM D, YYYY'), time: moment(session_time, 'HH:mm:ss').format('h:mm A'), duration: session_hours || session.session_totalhours, topics: topics || session.topics || 'N/A' };
      if (newUser) try { await sendSessionReassignedToEmail(newUser.email, { ...emailData, newTutorName: `${newUser.first_name} ${newUser.last_name}` }); } catch (error) { console.error('Reassignment email to new tutor failed (non-blocking):', error.message); }
      if (oldUser) try { await sendSessionReassignedFromEmail(oldUser.email, { ...emailData, oldTutorName: `${oldUser.first_name} ${oldUser.last_name}`, newTutorName: newUser ? `${newUser.first_name} ${newUser.last_name}` : 'N/A' }); } catch (error) { console.error('Reassignment email to old tutor failed (non-blocking):', error.message); }
    }
  }
}

function getLocalIPAddress() {
  for (const iface of Object.values(os.networkInterfaces())) for (const details of iface) if (details.family === 'IPv4' && !details.internal) return details.address;
  return 'localhost';
}
