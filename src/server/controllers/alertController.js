import {
  listAlerts,
  evaluateAlerts as evaluateAlertsService,
  markAlertRead as markAlertReadService,
} from '../services/alertService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getAlerts = async (req, res) => {
  try {
    const result = await listAlerts({
      semesterId: req.query.semester_id,
      dateFrom: req.query.date_from,
      dateTo: req.query.date_to,
      status: req.query.status,
      limit: req.query.limit,
    });
    return res.json(result);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const evaluateAlerts = async (req, res) => {
  try {
    const result = await evaluateAlertsService({ semesterId: req.query.semester_id });
    return res.json(result);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const markAlertRead = async (req, res) => {
  try {
    const result = await markAlertReadService({ alertId: req.params.id });
    return res.json(result);
  } catch (error) {
    return sendServiceError(res, error);
  }
};
