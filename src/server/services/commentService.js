import { QueryTypes } from 'sequelize';
import Comment from '../models/Comment.js';
import connection from '../connection.js';
import { sanitizeUserInput } from '../utils/sanitize.js';
import { NotFoundError, ValidationError } from './errors.js';

const COMMENTS_QUERY = `SELECT c.comment_id, CONCAT(u.first_name, ' ', u.last_name) as 'student_name',
        c.content as 'comment', c.created_at as 'creation_date', u.user_id as 'user_id'
 FROM comments c
 JOIN users u ON c.user_id = u.user_id
 JOIN sessions s ON s.session_id = c.session_id
 WHERE c.session_id = :session_id
 GROUP BY c.comment_id, student_name, comment, u.user_id;`;

function parseSessionId(sessionId) {
  const sanitized = sanitizeUserInput(sessionId);
  if (!Number.isInteger(Number(sanitized))) {
    throw new ValidationError('Invalid tutor ID');
  }
  return sanitized;
}

async function queryComments(sessionId, transaction) {
  const options = {
    type: QueryTypes.SELECT,
    replacements: { session_id: sessionId },
  };
  if (transaction) options.transaction = transaction;
  return connection.query(COMMENTS_QUERY, options);
}

export async function listComments({ sessionId }) {
  const sanitizedSessionId = parseSessionId(sessionId);
  if (!sessionId) return undefined;
  return queryComments(sanitizedSessionId);
}

export async function addComment({ sessionId, userId, content }) {
  const sanitizedSessionId = parseSessionId(sessionId);
  return connection.transaction(async (transaction) => {
    const comment = new Comment({ session_id: sessionId, user_id: userId, content });
    await comment.save({ transaction });
    return queryComments(sanitizedSessionId, transaction);
  });
}

export async function deleteComment({ commentId }) {
  return connection.transaction(async (transaction) => {
    const comment = await Comment.findByPk(commentId, { transaction });
    if (!comment) throw new NotFoundError('Comment not found');
    await comment.destroy({ transaction });
  });
}
