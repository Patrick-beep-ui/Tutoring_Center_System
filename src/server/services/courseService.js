import Course from '../models/Course.js';
import Major from '../models/Major.js';
import TutorCourse from '../models/TutorCourse.js';
import SemesterCourse from '../models/SemesterCourse.js';
import connection from '../connection.js';
import { QueryTypes, Sequelize } from 'sequelize';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

async function resolveCourseSemesterId(requested, transaction) {
  try {
    return await resolveSemesterId(requested, transaction ? { transaction } : {});
  } catch (error) {
    if (error.message === 'No current semester is set') {
      throw new NotFoundError(error.message);
    }
    throw error;
  }
}

export async function listCourses() {
  return Course.findAll({
    attributes: {
      include: [[Sequelize.fn('COUNT', Sequelize.fn('DISTINCT', Sequelize.col('user_id'))), 'tutors_counter']],
    },
    include: [
      { model: TutorCourse, attributes: [], required: false },
      { model: Major, attributes: ['major_name'], required: false },
    ],
    group: ['course_id', 'major_id'],
  });
}

export async function listSemesterCourses({ semesterId }) {
  const semester_id = await resolveCourseSemesterId(semesterId === 'current' ? null : semesterId);
  return connection.query(`
    SELECT
      c.course_id,
      c.course_name,
      c.course_code,
      c.credits,
      c.major_id,
      m.major_name,
      COUNT(DISTINCT CASE WHEN uc.status = 'Given' THEN uc.user_id END) AS tutors_counter
    FROM semester_courses sc
    JOIN courses c ON sc.course_id = c.course_id
    LEFT JOIN majors m ON c.major_id = m.major_id
    LEFT JOIN user_courses uc ON uc.course_id = c.course_id AND uc.semester_id = sc.semester_id
    WHERE sc.semester_id = :semester_id
    GROUP BY c.course_id, c.course_name, c.course_code, c.credits, c.major_id, m.major_name
    ORDER BY c.course_name;`, {
    replacements: { semester_id },
    type: QueryTypes.SELECT,
  });
}

export async function getCatalogWithSemesterFlag({ semesterId }) {
  const semester_id = await resolveCourseSemesterId(semesterId);
  return connection.query(`
    SELECT
      c.course_id,
      c.course_name,
      c.course_code,
      c.credits,
      c.major_id,
      m.major_name,
      (sc.semester_course_id IS NOT NULL) AS offered,
      COUNT(DISTINCT CASE WHEN uc.status = 'Given' AND uc.semester_id = :semester_id THEN uc.user_id END) AS tutors_counter
    FROM courses c
    LEFT JOIN majors m ON c.major_id = m.major_id
    LEFT JOIN semester_courses sc ON sc.course_id = c.course_id AND sc.semester_id = :semester_id
    LEFT JOIN user_courses uc ON uc.course_id = c.course_id
    GROUP BY c.course_id, c.course_name, c.course_code, c.credits, c.major_id, m.major_name, offered
    ORDER BY c.course_name;`, {
    replacements: { semester_id },
    type: QueryTypes.SELECT,
  });
}

export async function listCoursesByUser({ userId }) {
  return Course.findAll({
    attributes: {
      include: [[Sequelize.fn('COUNT', Sequelize.fn('DISTINCT', Sequelize.col('user_id'))), 'tutors_counter']],
    },
    include: [
      {
        model: TutorCourse,
        attributes: ['user_id', 'tutor_course_id'],
        required: true,
        where: { user_id: userId },
      },
      { model: Major, attributes: ['major_name', 'major_id'], required: false },
    ],
    group: ['course_id', 'major_id', 'TutorCourses.tutor_course_id', 'TutorCourses.user_id', 'Major.major_id'],
  });
}

export async function listCoursesByMajor({ majorId }) {
  if (!majorId) return;
  const semester_id = await resolveCourseSemesterId(null);
  return connection.query(`
    SELECT c.course_id, c.course_name, c.course_code, c.credits, c.major_id
    FROM courses c
    JOIN semester_courses sc ON sc.course_id = c.course_id
    WHERE c.major_id = :major_id AND sc.semester_id = :semester_id
    ORDER BY c.course_name;`, {
    replacements: { major_id: majorId, semester_id },
    type: QueryTypes.SELECT,
  });
}

export async function createCourse({ className, courseCode, courseCredits, majorId }) {
  const transaction = await connection.transaction();
  try {
    const existingCourse = await Course.findOne({ where: { course_code: courseCode }, transaction });
    if (existingCourse) throw new ConflictError('Course already exists with that code');

    const course = await Course.create({
      course_name: className,
      course_code: courseCode,
      credits: courseCredits,
      major_id: majorId,
    }, { transaction });

    const semester_id = await resolveCourseSemesterId(null, transaction);
    await SemesterCourse.create({ semester_id, course_id: course.course_id }, { transaction });
    await transaction.commit();
    return course;
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

export async function addCourseToSemester({ courseId, semesterId }) {
  const transaction = await connection.transaction();
  try {
    const course_id = sanitizeUserInput(courseId);
    const semester_id = await resolveCourseSemesterId(semesterId === 'current' ? null : semesterId, transaction);
    const course = await Course.findByPk(course_id, { transaction });
    if (!course) throw new NotFoundError('Course not found');

    const [, created] = await SemesterCourse.findOrCreate({
      where: { semester_id, course_id },
      defaults: { semester_id, course_id },
      transaction,
    });
    await transaction.commit();
    return { created };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

export async function removeCourseFromSemester({ courseId, semesterId }) {
  const transaction = await connection.transaction();
  try {
    const course_id = sanitizeUserInput(courseId);
    const semester_id = await resolveCourseSemesterId(semesterId === 'current' ? null : semesterId, transaction);
    const existing = await SemesterCourse.findOne({ where: { semester_id, course_id }, transaction });
    if (!existing) throw new NotFoundError('Course is not in this semester roster');

    const [assignmentRows] = await connection.query(
      `SELECT COUNT(*) AS cnt FROM user_courses WHERE course_id = :course_id AND semester_id = :semester_id`,
      { replacements: { course_id, semester_id }, type: QueryTypes.SELECT, transaction },
    );
    if (Number(assignmentRows.cnt) > 0) {
      throw new ValidationError(`Cannot remove: ${assignmentRows.cnt} tutor/student assignment(s) exist for this course in the selected semester. Reassign them first.`);
    }

    const [sessionRows] = await connection.query(
      `SELECT COUNT(*) AS cnt FROM sessions WHERE course_id = :course_id AND semester_id = :semester_id`,
      { replacements: { course_id, semester_id }, type: QueryTypes.SELECT, transaction },
    );
    if (Number(sessionRows.cnt) > 0) {
      throw new ValidationError(`Cannot remove: ${sessionRows.cnt} session(s) recorded for this course in the selected semester.`);
    }
    await existing.destroy({ transaction });
    await transaction.commit();
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

export async function listTutorCourses({ tutorId, semesterId }) {
  const id = sanitizeUserInput(tutorId);
  const semester_id = await resolveCourseSemesterId(semesterId);
  if (!id) return;

  return connection.query(`
    SELECT
      u.first_name AS tutor_first_name,
      u.last_name AS tutor_last_name,
      c.course_name,
      c.course_id,
      COUNT(CASE WHEN sd.session_status = 'completed' THEN s.session_id END) AS completed_sessions
    FROM users u
    JOIN user_courses uc ON u.user_id = uc.user_id AND uc.semester_id = :semester_id
    LEFT JOIN courses c ON uc.course_id = c.course_id
    LEFT JOIN sessions s ON u.user_id = s.tutor_id
      AND s.course_id = c.course_id
      AND s.semester_id = :semester_id
    LEFT JOIN session_details sd ON s.session_id = sd.session_id
    WHERE u.user_id = :user_id
    GROUP BY u.user_id, c.course_id
    ORDER BY tutor_first_name, tutor_last_name, c.course_name, c.course_id;`, {
    replacements: { user_id: id, semester_id },
    type: QueryTypes.SELECT,
  });
}
