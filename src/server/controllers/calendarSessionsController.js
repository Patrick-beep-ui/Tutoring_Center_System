import {
    acceptSessionRequest,
    createSessionRequest,
    declineSessionRequest,
    getSessionsByTutor as getSessionsByTutorService,
    sendDeclineJustification as sendDeclineJustificationService,
} from '../services/calendarSessionService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getSessionsByTutor = async (req, res) => {
    try {
        const sessions = await getSessionsByTutorService({ tutorId: req.params.tutor_id, semesterId: req.query.semester_id });
        res.status(200).json({ sessions });
    } catch (e) {
        if (e.message === 'No current semester is set') return res.status(404).json({ error: e.message });
        return sendServiceError(res, e);
    }
};

export const createSession = async (req, res) => {
    try {
        await createSessionRequest({
            tutorId: req.params.tutor_id,
            data: req.body,
            applicationUrl: process.env.APPLICATION_URL || `${req.protocol}://${req.get('host')}`,
        });
        res.status(201).json({
            msg: 'Session request sent to the tutor. Waiting for acceptance.',
        });
    }
    catch(e) {
        return sendServiceError(res, e);
    }
};

export const acceptSession = async (req, res) => {
    try {
        await acceptSessionRequest({ sessionId: req.params.session_id, token: req.query.token });
        return res.redirect(`${process.env.APPLICATION_URL || `${req.protocol}://${req.get('host')}`}/session-accepted`);
    } catch (e) {
        if (e.code) return sendServiceError(res, e, { messageKey: 'msg' });
        console.error(e);
        return res.redirect(`${process.env.APPLICATION_URL || `${req.protocol}://${req.get('host')}`}/server-error-505`);
    }
};

export const declineSession = async (req, res) => {
    try {
        const { tutorId } = await declineSessionRequest({ sessionId: req.params.session_id, token: req.query.token });
        const applicationUrl = process.env.APPLICATION_URL || `${req.protocol}://${req.get('host')}`;
        return res.redirect(`${applicationUrl}/session-declined?sid=${req.params.session_id}&tid=${tutorId}`);
    } catch (e) {
        return sendServiceError(res, e, { messageKey: 'msg', fallbackMessage: 'Error declining the session' });
    }
};

export const sendDeclineJustification = async (req, res) => {
    try {
      await sendDeclineJustificationService({ sessionId: req.params.session_id, ...req.body });
      res.status(200).json({ msg: "Justification email sent successfully." });
    } catch (e) {
      return sendServiceError(res, e, { messageKey: 'msg', fallbackMessage: 'Internal server error while sending justification.' });
    }
  };
