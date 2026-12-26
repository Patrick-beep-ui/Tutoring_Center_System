import connection from '../connection.js';
import Comment from '../models/Comment.js';
import Course from '../models/Course.js';
import SessionDetail from '../models/SessionDetail.js';
import SessionFeedback from '../models/SessionFeedback.js';
import TutorSession from '../models/TutorSession.js';
import User from '../models/User.js';
import { sendSessionCancelationEmail } from '../mail.js';
import moment from 'moment';
import { NotFoundError } from './errors.js';

export async function cancelSession({ sessionId, message }) {
  const [sessionDetail, session] = await Promise.all([
    SessionDetail.findOne({ where: { session_id: sessionId } }),
    TutorSession.findOne({ where: { session_id: sessionId } }),
  ]);
  if (!session) throw new NotFoundError('Session not found');

  const student = await User.findOne({ where: { ku_id: session.student_id } });
  if (sessionDetail) await sessionDetail.update({ session_status: 'canceled' });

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
