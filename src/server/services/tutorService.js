import { QueryTypes } from 'sequelize';
import User from '../models/User.js';
import Contact from '../models/Contact.js';
import TutorCourse from '../models/TutorCourse.js';
import Tutor from '../models/Tutor.js';
import Schedule from '../models/Schedule.js';
import connection from '../connection.js';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

async function resolveSemesterIdOrNotFound(requested) {
  try {
    return await resolveSemesterId(requested);
  } catch (error) {
    if (error.message === 'No current semester is set') {
      throw new NotFoundError(error.message);
    }
    throw error;
  }
}

export async function listTutors({ semesterId }) {
  const resolvedSemesterId = await resolveSemesterId(semesterId);
  return connection.query(`
        SELECT CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', u.email as 'tutor_email', u.ku_id as 'tutor_id', m.major_name as 'tutor_major', GROUP_CONCAT(DISTINCT c.course_code ORDER BY c.course_code SEPARATOR ', ') AS tutor_courses, GROUP_CONCAT(DISTINCT c.course_name ORDER BY c.course_name SEPARATOR ', ') AS tutor_courses_names, t.tutor_id as 'id'
        FROM users u
        JOIN tutors t ON u.user_id = t.user_id
        JOIN majors m ON u.major_id = m.major_id
        JOIN user_courses tc ON t.user_id = tc.user_id AND tc.semester_id = :semester_id
        JOIN courses c ON c.course_id = tc.course_id
        WHERE tc.status = 'Given'
        GROUP BY tutor_name, tutor_email, tutor_id, tutor_major, id
        ORDER BY tutor_id;`, {
    type: QueryTypes.SELECT,
    replacements: { semester_id: resolvedSemesterId },
  });
}

export async function listTutorsByUser({ userId, semesterId }) {
  const sanitizedUserId = sanitizeUserInput(userId);
  const resolvedSemesterId = await resolveSemesterId(semesterId);
  return connection.query(`SELECT
                CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name',
                u.email as 'tutor_email',
                u.ku_id as 'tutor_id',
                m.major_name as 'tutor_major',
                GROUP_CONCAT(DISTINCT c.course_code ORDER BY c.course_code SEPARATOR ', ') AS tutor_courses,
                t.tutor_id as 'id'
            FROM
                users u
            JOIN
                tutors t ON u.user_id = t.user_id
            JOIN
                majors m ON u.major_id = m.major_id
            JOIN
                user_courses tc ON t.user_id = tc.user_id AND tc.semester_id = :semester_id
            JOIN
                courses c ON c.course_id = tc.course_id
            WHERE
                tc.status = 'Given'
                AND c.course_id IN (SELECT course_id FROM user_courses WHERE user_id = :user_id AND status = 'Received' AND semester_id = :semester_id)
            GROUP BY
                tutor_name, tutor_email, tutor_id, tutor_major, id
            ORDER BY
                tutor_id;`, {
    type: QueryTypes.SELECT,
    replacements: { user_id: sanitizedUserId, semester_id: resolvedSemesterId },
  });
}

export async function createTutor({ firstName, lastName, email, kuId, majorId, phoneNumber, courseIds, schedules }) {
  const currentSemesterId = await resolveSemesterId(null);

  return connection.transaction(async (transaction) => {
    try {
      const user = new User({
        first_name: firstName,
        last_name: lastName,
        email,
        role: 'tutor',
        ku_id: kuId,
        major_id: majorId,
      });
      await user.save({ transaction });
      const userId = user.user_id;

      const tutor = new Tutor({ tutor_id: userId, user_id: userId });
      await tutor.save({ transaction });

      const phone = new Contact({ user_id: userId, phone_number: phoneNumber });
      await phone.save({ transaction });

      if (Array.isArray(schedules)) {
        for (const schedule of schedules) {
          for (const day of schedule.days) {
            const newSchedule = new Schedule({
              user_id: tutor.tutor_id,
              day,
              start_time: schedule.start_time,
              end_time: schedule.end_time,
              semester_id: currentSemesterId,
            });
            await newSchedule.save({ transaction });
          }
        }
      }

      if (Array.isArray(courseIds)) {
        for (const courseId of courseIds) {
          const tutorCourse = new TutorCourse({
            course_id: courseId,
            user_id: tutor.tutor_id,
            status: 'Given',
            semester_id: currentSemesterId,
          });
          await tutorCourse.save({ transaction });
        }
      }

      return Tutor.findAll({ transaction });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const value = error.errors[0].value;
        throw new ConflictError(`The value "${value}" already exists.`);
      }
      throw error;
    }
  });
}

export async function getTutorById({ tutorId }) {
  const sanitizedTutorId = sanitizeUserInput(tutorId);
  return connection.query(`SELECT CONCAT(u.first_name, ' ', u.last_name) as 'tutor_name', u.email as 'tutor_email', u.ku_id as 'tutor_id', m.major_name as 'tutor_major', t.official_schedule as 'tutor_schedule', c.phone_number as 'contact'
        FROM users u JOIN tutors t ON u.user_id = t.user_id
        JOIN majors m ON u.major_id = m.major_id
        JOIN contacts c ON t.user_id = c.user_id
        WHERE t.tutor_id = :tutor_id
        GROUP BY tutor_name, tutor_email, tutor_id, tutor_major, tutor_schedule, contact
        ORDER BY tutor_id;`, {
    type: QueryTypes.SELECT,
    replacements: { tutor_id: sanitizedTutorId },
  });
}

export async function updateTutorCourses({ tutorId, courseIds, semesterId }) {
  const sanitizedTutorId = sanitizeUserInput(tutorId);
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  if (!Array.isArray(courseIds)) {
    throw new ValidationError('course_ids must be an array');
  }

  const tutor = await Tutor.findByPk(sanitizedTutorId);
  if (!tutor) throw new NotFoundError('Tutor not found');

  await connection.transaction(async (transaction) => {
    await TutorCourse.destroy({
      where: { user_id: sanitizedTutorId, status: 'Given', semester_id: resolvedSemesterId },
      transaction,
    });

    if (courseIds.length > 0) {
      const records = courseIds.map((course_id) => ({
        course_id,
        user_id: sanitizedTutorId,
        status: 'Given',
        semester_id: resolvedSemesterId,
      }));
      await TutorCourse.bulkCreate(records, { transaction });
    }
  });

  return connection.query(`
            SELECT
                c.course_id,
                c.course_name,
                c.course_code,
                COUNT(CASE WHEN sd.session_status = 'completed' THEN s.session_id END) AS completed_sessions
            FROM
                user_courses uc
            JOIN
                courses c ON uc.course_id = c.course_id
            LEFT JOIN
                sessions s ON uc.user_id = s.tutor_id AND s.course_id = c.course_id AND s.semester_id = :semester_id
            LEFT JOIN
                session_details sd ON s.session_id = sd.session_id
            WHERE
                uc.user_id = :user_id AND uc.status = 'Given' AND uc.semester_id = :semester_id
            GROUP BY
                c.course_id, c.course_name, c.course_code
            ORDER BY
                c.course_name;`, {
    replacements: { user_id: sanitizedTutorId, semester_id: resolvedSemesterId },
    type: QueryTypes.SELECT,
  });
}
