import { QueryTypes } from 'sequelize';
import connection from '../connection.js';
import Schedule from '../models/Schedule.js';
import Tutor from '../models/Tutor.js';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { NotFoundError, ValidationError } from './errors.js';

async function resolveSemesterIdOrNotFound(requested, options = {}) {
  try {
    return await resolveSemesterId(requested, options);
  } catch (error) {
    if (error.message === 'No current semester is set') {
      throw new NotFoundError(error.message);
    }
    throw error;
  }
}

export async function listAllSchedules({ semesterId }) {
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  return connection.query(`
    SELECT s.schedule_id, s.day, s.start_time, s.end_time,
        CONCAT(u.first_name, ' ', u.last_name) AS tutor_name,
        u.ku_id AS tutor_id,
        t.tutor_id AS id,
        m.major_name AS tutor_major
    FROM schedules s
    JOIN tutors t ON t.tutor_id = s.user_id
    JOIN users u ON u.user_id = t.user_id
    LEFT JOIN majors m ON m.major_id = u.major_id
    WHERE s.semester_id = :semester_id
    ORDER BY FIELD(s.day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'), s.start_time;`, {
    type: QueryTypes.SELECT,
    replacements: { semester_id: resolvedSemesterId },
  });
}

export async function listTutorSchedules({ tutorId, semesterId }) {
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  return Schedule.findAll({
    where: { user_id: tutorId, semester_id: resolvedSemesterId },
  });
}

export async function updateTutorSchedules({ tutorId, schedules, semesterId }) {
  const sanitizedTutorId = sanitizeUserInput(tutorId);
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  if (!Array.isArray(schedules)) {
    throw new ValidationError('schedules must be an array');
  }

  return connection.transaction(async (transaction) => {
    const tutor = await Tutor.findByPk(sanitizedTutorId, { transaction });
    if (!tutor) throw new NotFoundError('Tutor not found');

    await Schedule.destroy({
      where: { user_id: sanitizedTutorId, semester_id: resolvedSemesterId },
      transaction,
    });

    const records = [];
    for (const block of schedules) {
      if (!block.days || !Array.isArray(block.days) || !block.start_time || !block.end_time) {
        continue;
      }
      for (const day of block.days) {
        records.push({
          user_id: sanitizedTutorId,
          day,
          start_time: block.start_time,
          end_time: block.end_time,
          semester_id: resolvedSemesterId,
        });
      }
    }
    if (records.length > 0) {
      await Schedule.bulkCreate(records, { transaction });
    }

    return Schedule.findAll({
      where: { user_id: sanitizedTutorId, semester_id: resolvedSemesterId },
      order: [['day', 'ASC'], ['start_time', 'ASC']],
      transaction,
    });
  });
}

export async function clearTutorSchedules({ tutorId, semesterId }) {
  const sanitizedTutorId = sanitizeUserInput(tutorId);
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);

  return connection.transaction(async (transaction) => {
    const tutor = await Tutor.findByPk(sanitizedTutorId, { transaction });
    if (!tutor) throw new NotFoundError('Tutor not found');

    await Schedule.destroy({
      where: { user_id: sanitizedTutorId, semester_id: resolvedSemesterId },
      transaction,
    });
  });
}
