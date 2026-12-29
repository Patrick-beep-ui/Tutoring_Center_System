import {
  createFeedback as createFeedbackRecord,
  listFeedbacks,
} from '../services/feedbackService.js';
import { sendServiceError } from './serviceErrorHandler.js';
import { NotFoundError, ValidationError } from '../services/errors.js';

export const createFeedback = async (req, res) => {
  const { sessionId, rating, feedback, user_id } = req.body;
  try {
    await createFeedbackRecord({ sessionId, rating, feedback, userKuId: user_id });
    return res.status(200).send('Thank you for your feedback!');
  } catch (error) {
    if (error instanceof ValidationError) return res.status(400).send(error.message);
    if (error instanceof NotFoundError) return res.status(404).send(error.message);
    console.error('Error saving feedback:', error);
    return res.status(500).send('Internal Server Error');
  }
};

export const getFeedbacks = async (req, res) => {
  try {
    const feedbacks = await listFeedbacks({
      dateFrom: req.query.date_from,
      dateTo: req.query.date_to,
    });
    return res.json({ feedbacks });
  } catch (error) {
    if (error instanceof ValidationError) return sendServiceError(res, error);
    console.error('Error fetching feedbacks:', error);
    return res.status(500).send('Internal Server Error');
  }
};
