import connection from '../connection.js';
import Semester from '../models/Semester.js';
import TutorSession from '../models/TutorSession.js';
import { QueryTypes } from 'sequelize';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

export async function listSemesters() {
  const terms = await Semester.findAll({
    order: [['semester_year', 'DESC'], ['semester_id', 'DESC']],
  });

  const [courseCounts] = await connection.query(`
    SELECT semester_id, COUNT(DISTINCT course_id) AS courses
    FROM semester_courses GROUP BY semester_id`);
  const [rosterCounts] = await connection.query(`
    SELECT semester_id,
      SUM(status = 'Given') AS tutors,
      SUM(status = 'Received') AS students
    FROM user_courses GROUP BY semester_id`);
  const [scheduleCounts] = await connection.query(`
    SELECT semester_id, COUNT(*) AS schedules
    FROM schedules GROUP BY semester_id`);

  const countMap = {};
  for (const row of courseCounts) {
    countMap[row.semester_id] = { courses: Number(row.courses), tutors: 0, students: 0, schedules: 0 };
  }
  for (const row of rosterCounts) {
    countMap[row.semester_id] = {
      ...(countMap[row.semester_id] || { courses: 0, schedules: 0 }),
      tutors: Number(row.tutors),
      students: Number(row.students),
    };
  }
  for (const row of scheduleCounts) {
    countMap[row.semester_id] = {
      ...(countMap[row.semester_id] || { courses: 0, tutors: 0, students: 0 }),
      schedules: Number(row.schedules),
    };
  }

  return terms.map((term) => ({
    ...term.toJSON(),
    roster_counts: countMap[term.semester_id] || { courses: 0, tutors: 0, students: 0, schedules: 0 },
  }));
}

export async function createSemester({ semesterType, semesterCode, semesterYear, weeks, startDate }) {
  try {
    return await connection.transaction(async (transaction) => Semester.create({
      semester_type: semesterType,
      semester_code: semesterCode,
      semester_year: semesterYear,
      weeks,
      start_date: startDate || null,
    }, { transaction }));
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      throw new ConflictError('This semester already exists');
    }
    throw error;
  }
}

export async function getCurrentSemester() {
  const currentSemester = await Semester.findOne({ where: { is_current: true } });
  if (!currentSemester) throw new NotFoundError('No current semester found');
  return currentSemester;
}

export async function setCurrentSemester({ semesterId }) {
  const transaction = await connection.transaction();
  try {
    const term = await Semester.findByPk(semesterId, { transaction });
    if (!term) throw new NotFoundError('Semester not found');
    if (term.is_current) throw new ValidationError('This semester is already the current one');

    await Semester.update(
      { is_current: false },
      { where: { is_current: true }, transaction },
    );
    term.is_current = true;
    await term.save({ transaction });
    await transaction.commit();
    return term;
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

export async function deleteSemester({ semesterId }) {
  await connection.transaction(async (transaction) => {
    const term = await Semester.findByPk(semesterId, { transaction });
    if (!term) throw new NotFoundError('Semester not found');
    if (term.is_current) {
      throw new ValidationError('Cannot delete the current semester. Set another semester as current first.');
    }

    const sessionCount = await TutorSession.count({ where: { semester_id: semesterId }, transaction });
    if (sessionCount > 0) {
      throw new ValidationError(`Cannot delete this semester: it has ${sessionCount} session(s) recorded. Historical data must be preserved.`);
    }

    await term.destroy({ transaction });
  });
}

export async function copySemesterRoster({ targetId, sourceId, options = {} }) {
  const transaction = await connection.transaction();
  try {
    const target_id = Number(targetId);
    const source_id = Number(sourceId);
    const { courses = true, tutors = true, students = true, schedules = true } = options;

    if (!Number.isInteger(target_id) || !Number.isInteger(source_id)) {
      throw new ValidationError('Invalid semester ids');
    }
    if (target_id === source_id) {
      throw new ValidationError('Cannot copy a semester onto itself');
    }

    const [target, source] = await Promise.all([
      Semester.findByPk(target_id, { transaction }),
      Semester.findByPk(source_id, { transaction }),
    ]);
    if (!target || !source) throw new NotFoundError('Semester not found');

    const copied = {};

    if (courses) {
      const [pending] = await connection.query(`
        SELECT COUNT(*) AS cnt
        FROM semester_courses sc
        WHERE sc.semester_id = :source
          AND NOT EXISTS (
            SELECT 1 FROM semester_courses x
            WHERE x.semester_id = :target AND x.course_id = sc.course_id
          )`, {
        replacements: { target: target_id, source: source_id },
        type: QueryTypes.SELECT,
        transaction,
      });
      await connection.query(`
        INSERT INTO semester_courses (semester_id, course_id)
        SELECT :target, sc.course_id
        FROM semester_courses sc
        WHERE sc.semester_id = :source
          AND NOT EXISTS (
            SELECT 1 FROM semester_courses x
            WHERE x.semester_id = :target AND x.course_id = sc.course_id
          )`, { replacements: { target: target_id, source: source_id }, transaction });
      copied.courses = Number(pending.cnt);
    }

    if (tutors) {
      const [pending] = await connection.query(`
        SELECT COUNT(*) AS cnt
        FROM user_courses uc
        WHERE uc.semester_id = :source AND uc.status = 'Given'
          AND NOT EXISTS (
            SELECT 1 FROM user_courses x
            WHERE x.user_id = uc.user_id AND x.course_id = uc.course_id
              AND x.status = 'Given' AND x.semester_id = :target
          )`, {
        replacements: { target: target_id, source: source_id },
        type: QueryTypes.SELECT,
        transaction,
      });
      await connection.query(`
        INSERT INTO user_courses (course_id, user_id, status, semester_id)
        SELECT uc.course_id, uc.user_id, 'Given', :target
        FROM user_courses uc
        WHERE uc.semester_id = :source AND uc.status = 'Given'
          AND NOT EXISTS (
            SELECT 1 FROM user_courses x
            WHERE x.user_id = uc.user_id AND x.course_id = uc.course_id
              AND x.status = 'Given' AND x.semester_id = :target
          )`, { replacements: { target: target_id, source: source_id }, transaction });
      copied.tutors = Number(pending.cnt);
    }

    if (students) {
      const [pending] = await connection.query(`
        SELECT COUNT(*) AS cnt
        FROM user_courses uc
        WHERE uc.semester_id = :source AND uc.status = 'Received'
          AND NOT EXISTS (
            SELECT 1 FROM user_courses x
            WHERE x.user_id = uc.user_id AND x.course_id = uc.course_id
              AND x.status = 'Received' AND x.semester_id = :target
          )`, {
        replacements: { target: target_id, source: source_id },
        type: QueryTypes.SELECT,
        transaction,
      });
      await connection.query(`
        INSERT INTO user_courses (course_id, user_id, status, semester_id)
        SELECT uc.course_id, uc.user_id, 'Received', :target
        FROM user_courses uc
        WHERE uc.semester_id = :source AND uc.status = 'Received'
          AND NOT EXISTS (
            SELECT 1 FROM user_courses x
            WHERE x.user_id = uc.user_id AND x.course_id = uc.course_id
              AND x.status = 'Received' AND x.semester_id = :target
          )`, { replacements: { target: target_id, source: source_id }, transaction });
      copied.students = Number(pending.cnt);
    }

    if (tutors || students) {
      await connection.query(`
        INSERT INTO semester_courses (semester_id, course_id)
        SELECT DISTINCT :target, uc.course_id
        FROM user_courses uc
        WHERE uc.semester_id = :target
          AND NOT EXISTS (
            SELECT 1 FROM semester_courses x
            WHERE x.semester_id = :target AND x.course_id = uc.course_id
          )`, { replacements: { target: target_id }, transaction });
    }

    if (schedules) {
      const [pending] = await connection.query(`
        SELECT COUNT(*) AS cnt
        FROM schedules s
        WHERE s.semester_id = :source
          AND NOT EXISTS (
            SELECT 1 FROM schedules x
            WHERE x.user_id = s.user_id AND x.day = s.day
              AND x.start_time = s.start_time AND x.end_time = s.end_time
              AND x.semester_id = :target
          )`, {
        replacements: { target: target_id, source: source_id },
        type: QueryTypes.SELECT,
        transaction,
      });
      await connection.query(`
        INSERT INTO schedules (user_id, day, start_time, end_time, semester_id)
        SELECT s.user_id, s.day, s.start_time, s.end_time, :target
        FROM schedules s
        WHERE s.semester_id = :source
          AND NOT EXISTS (
            SELECT 1 FROM schedules x
            WHERE x.user_id = s.user_id AND x.day = s.day
              AND x.start_time = s.start_time AND x.end_time = s.end_time
              AND x.semester_id = :target
          )`, { replacements: { target: target_id, source: source_id }, transaction });
      copied.schedules = Number(pending.cnt);
    }

    await transaction.commit();
    return { target, source, copied };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}
