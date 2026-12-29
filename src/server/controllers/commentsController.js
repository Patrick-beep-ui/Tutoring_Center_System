import {
  listComments,
  addComment as addCommentRecord,
  deleteComment as deleteCommentRecord,
} from '../services/commentService.js';
import { sendServiceError } from './serviceErrorHandler.js';
import { NotFoundError } from '../services/errors.js';

export const getComments = async (req, res) => {
  try {
    const comments = await listComments({ sessionId: req.params.session_id });
    if (comments === undefined) return;
    return res.status(200).json({ comments });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const addComment = async (req, res) => {
  try {
    const comments = await addCommentRecord({
      sessionId: req.params.session_id,
      userId: req.body.user_id,
      content: req.body.content,
    });
    return res.status(200).json({ comments });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const deleteComment = async (req, res) => {
  try {
    await deleteCommentRecord({ commentId: req.params.comment_id });
    return res.status(200).json({ msg: 'Comment Deleted Successfully' });
  } catch (error) {
    return sendServiceError(res, error, { messageKey: error instanceof NotFoundError ? 'msg' : 'error' });
  }
};
