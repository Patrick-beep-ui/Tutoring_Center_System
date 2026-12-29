import connection from '../connection.js';
import SessionDetail from '../models/SessionDetail.js';
import SessionStudent from '../models/SessionStudent.js';
import SessionFeedback from '../models/SessionFeedback.js';
import TutorSession from '../models/TutorSession.js';
import User from '../models/User.js';
import { NotFoundError, ValidationError } from './errors.js';

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '');

export async function createFeedback({ sessionId, rating, feedback, userKuId }) {
  return connection.transaction(async (transaction) => {
    const sessionDetail = await SessionDetail.findByPk(sessionId, { transaction });

    let isAuthorized = false;
    if (sessionDetail && sessionDetail.session_type === 'group') {
      const member = await SessionStudent.findOne({
        where: { session_id: sessionId, student_id: userKuId },
        transaction,
      });
      isAuthorized = Boolean(member);
    } else {
      const session = await TutorSession.findOne({
        where: { session_id: sessionId, student_id: userKuId },
        transaction,
      });
      isAuthorized = Boolean(session);
    }
    if (!isAuthorized) throw new NotFoundError('Session not found');

    const user = await User.findOne({ where: { ku_id: userKuId }, transaction });
    if (!user) throw new NotFoundError('User not found');

    const existingFeedback = await SessionFeedback.findOne({
      where: { session_id: sessionId, user_id: user.user_id },
      transaction,
    });
    if (existingFeedback) {
      throw new ValidationError('Feedback already submitted for this session by this user');
    }

    await SessionFeedback.create({
      session_id: sessionId,
      user_id: user.user_id,
      rating,
      feedback_text: feedback,
    }, { transaction });
  });
}

export async function listFeedbacks({ dateFrom, dateTo }) {
  if ((dateFrom && !isDate(dateFrom)) || (dateTo && !isDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) {
    throw new ValidationError('Invalid date range');
  }

  let where = '';
  const replacements = {};
  if (dateFrom) {
    where += ' AND f.created_at >= :date_from';
    replacements.date_from = dateFrom;
  }
  if (dateTo) {
    where += ' AND f.created_at < DATE_ADD(:date_to, INTERVAL 1 DAY)';
    replacements.date_to = dateTo;
  }

  return connection.query(
    `SELECT
    f.feedback_id as 'feedback_id', s.session_id as 'session_id', CONCAT(t.first_name, ' ', t.last_name) as 'tutor_name', CONCAT(st.first_name, ' ', st.last_name) as 'student_name', f.feedback_text as 'feedback_text', f.rating as 'rating', f.created_at as 'creation_date', c.course_name as 'course_name'
    FROM session_feedback f JOIN sessions s ON f.session_id = s.session_id
    JOIN users t ON s.tutor_id = t.user_id
    JOIN users st ON f.user_id = st.user_id
    JOIN courses c ON s.course_id = c.course_id
    WHERE 1 = 1 ${where}
    GROUP BY feedback_id, session_id, feedback_text, rating, creation_date, course_name
    ORDER BY feedback_id;`,
    { type: connection.QueryTypes.SELECT, replacements }
  );
}
