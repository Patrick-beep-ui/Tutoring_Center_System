import { QueryTypes } from 'sequelize';
import User from '../models/User.js';
import Contact from '../models/Contact.js';
import Major from '../models/Major.js';
import TutorCourse from '../models/TutorCourse.js';
import connection from '../connection.js';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { NotFoundError, ValidationError } from './errors.js';

const USER_COURSES_SQL = `
            SELECT
                c.course_id,
                c.course_code,
                c.course_name,
                COUNT(sd.session_id) AS qtyOfSessions
            FROM
                user_courses uc
            JOIN
                courses c ON uc.course_id = c.course_id
            LEFT JOIN
                sessions s ON s.course_id = c.course_id AND s.student_id = :ku_id AND s.semester_id = :semester_id
            LEFT JOIN
                session_details sd ON s.session_id = sd.session_id AND sd.session_status = 'completed'
            WHERE
                uc.user_id = :user_id AND uc.status = 'Received' AND uc.semester_id = :semester_id
            GROUP BY
                c.course_id, c.course_code, c.course_name;`;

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

export async function listUsers() {
  return User.find({});
}

export async function getUser({ userId }) {
  const user = await User.findOne({
    where: { user_id: userId },
    include: [
      { model: Major, attributes: ['major_name'], required: false },
      { model: Contact, attributes: ['phone_number'], required: false },
    ],
  });
  if (!user) throw new NotFoundError('User not found');
  return user;
}

export async function getUserById({ userId }) {
  const user = await User.findByPk(userId, {
    include: [{ model: Contact, attributes: ['phone_number'], required: false }],
  });
  if (!user) throw new NotFoundError('User not found');
  return user;
}

export async function editUser({ userId, first_name, last_name, email, phone_number }) {
  return connection.transaction(async (transaction) => {
    const user = await User.findByPk(userId, { transaction });
    if (!user) throw new NotFoundError('User not found');

    user.first_name = first_name || user.first_name;
    user.last_name = last_name || user.last_name;
    user.email = email || user.email;

    if (phone_number) {
      let contact = await Contact.findOne({ where: { user_id: userId }, transaction });
      if (contact) {
        contact.phone_number = phone_number;
        await contact.save({ transaction });
      } else {
        contact = new Contact({ user_id: userId, phone_number });
        await contact.save({ transaction });
      }
    }

    await user.save({ transaction });
    return user;
  });
}

export async function listUserCourses({ userId, kuId, semesterId }) {
  const sanitizedUserId = sanitizeUserInput(userId);
  const sanitizedKuId = sanitizeUserInput(kuId);
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);

  return connection.query(USER_COURSES_SQL, {
    replacements: { user_id: sanitizedUserId, ku_id: sanitizedKuId, semester_id: resolvedSemesterId },
    type: QueryTypes.SELECT,
  });
}

export async function updateStudentCourses({ userId, courseIds, semesterId }) {
  const sanitizedUserId = sanitizeUserInput(userId);
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  if (!Array.isArray(courseIds)) {
    throw new ValidationError('course_ids must be an array');
  }

  const user = await User.findByPk(sanitizedUserId);
  if (!user) throw new NotFoundError('Student not found');

  await connection.transaction(async (transaction) => {
    await TutorCourse.destroy({
      where: { user_id: sanitizedUserId, status: 'Received', semester_id: resolvedSemesterId },
      transaction,
    });

    if (courseIds.length > 0) {
      const records = courseIds.map((course_id) => ({
        course_id,
        user_id: sanitizedUserId,
        status: 'Received',
        semester_id: resolvedSemesterId,
      }));
      await TutorCourse.bulkCreate(records, { transaction });
    }
  });

  return connection.query(USER_COURSES_SQL, {
    replacements: { user_id: sanitizedUserId, ku_id: user.ku_id, semester_id: resolvedSemesterId },
    type: QueryTypes.SELECT,
  });
}
