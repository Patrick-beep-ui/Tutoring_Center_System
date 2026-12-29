import * as reportService from '../services/reportService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getReportData = async (req, res) => {
  try {
    const report = await reportService.getReportSummary({ semesterId: req.query.semester_id });
    return res.status(200).json({ report });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getMajorSessions = async (req, res) => {
  try {
    const sessions = await reportService.getMajorSessions({ semesterId: req.query.semester_id });
    return res.status(200).json({ sessions });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getSessionsReport = async (req, res) => {
  try {
    const data = await reportService.getSessionsReport({ semesterId: req.query.semester_id });
    return res.status(200).json(data);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getTutorsReport = async (req, res) => {
  try {
    const data = await reportService.getTutorsReport({ semesterId: req.query.semester_id });
    return res.status(200).json(data);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getStudentsReport = async (req, res) => {
  try {
    const data = await reportService.getStudentsReport({ semesterId: req.query.semester_id });
    return res.status(200).json(data);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getMajorsReport = async (req, res) => {
  try {
    const data = await reportService.getMajorsReport({ semesterId: req.query.semester_id });
    return res.status(200).json(data);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getTopTutors = async (req, res) => {
  try {
    const data = await reportService.getTopTutors({
      semesterId: req.query.semester_id,
      limit: req.query.limit,
    });
    return res.json(data);
  } catch (error) {
    return sendServiceError(res, error);
  }
};
