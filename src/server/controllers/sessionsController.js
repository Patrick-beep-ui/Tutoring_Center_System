import * as sessionService from '../services/sessionService.js';
import { sendServiceError } from './serviceErrorHandler.js';

function handleError(res, error, fallbackMessage = 'Internal server error') {
  if (error.message === 'No current semester is set') return res.status(404).json({ error: error.message });
  return sendServiceError(res, error, { fallbackMessage });
}

export const getSessions = async (req, res) => {
  try {
    const sessions = await sessionService.getSessions({ semesterId: req.query.semester_id });
    return res.status(200).json({ sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const getSessionsByTutor = async (req, res) => {
  try {
    const sessions = await sessionService.getSessionsByTutor({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id,
    });
    return res.status(200).json({ sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const getSessionsByTutorCourse = async (req, res) => {
  try {
    const sessions = await sessionService.getSessionsByTutorCourse({
      tutorId: req.params.tutor_id,
      courseId: req.params.course_id,
      semesterId: req.query.semester_id,
    });
    return res.status(200).json({ sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const getTutorSessionById = async (req, res) => {
  try {
    const session = await sessionService.getTutorSessionById({ sessionId: req.params.session_id });
    return res.status(200).json(session);
  } catch (error) {
    return handleError(res, error);
  }
};

export const getSessionDetails = async (req, res) => {
  try {
    const details = await sessionService.getSessionDetails({ sessionId: req.params.session_id });
    return res.status(200).json(details);
  } catch (error) {
    return handleError(res, error);
  }
};

export const getScheduledSessionsCount = async (req, res) => {
  try {
    const scheduled_sessions = await sessionService.getScheduledSessionsCount({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id,
    });
    return res.status(200).json({ scheduled_sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const getScheduledSessionsItems = async (req, res) => {
  try {
    const scheduled_sessions = await sessionService.getScheduledSessionsItems({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id,
    });
    return res.status(200).json({ scheduled_sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const addSession = async (req, res) => {
  try {
    const sessions = await sessionService.addSession({
      tutorId: req.params.tutor_id,
      courseId: req.params.course_id,
      data: req.body,
    });
    return res.status(201).json({ msg: 'Session added successfully', sessions });
  } catch (error) {
    return handleError(res, error);
  }
};

export const editSession = async (req, res) => {
  try {
    await sessionService.editSession({
      sessionId: req.params.session_id,
      data: req.body,
      applicationUrl: process.env.APPLICATION_URL || `${req.protocol}://${req.get('host')}`,
    });
    return res.json({ message: 'Session updated successfully' });
  } catch (error) {
    return handleError(res, error);
  }
};

export const cancelSession = async (req, res) => {
  try {
    const session = await sessionService.cancelSession({
      sessionId: req.params.session_id,
      message: req.body.message,
    });
    return res.status(201).json({ message: 'Session canceled successfully', session });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal Server Error ' });
  }
};

export const deleteSession = async (req, res) => {
  try {
    const { detailsDeleted } = await sessionService.deleteSession({ sessionId: req.params.session_id });
    return res.status(200).json({ message: 'Session deleted successfully', detailsDeleted });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal Server Error' });
  }
};
