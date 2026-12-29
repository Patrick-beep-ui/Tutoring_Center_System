import {
  listAllSchedules,
  listTutorSchedules,
  updateTutorSchedules,
  clearTutorSchedules,
} from '../services/scheduleService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getAllSchedules = async (req, res) => {
  try {
    const schedules = await listAllSchedules({ semesterId: req.query.semester_id });
    return res.json({ schedules });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const getSchedules = async (req, res) => {
  try {
    const schedules = await listTutorSchedules({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id,
    });
    return res.json({ schedules });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const updateSchedules = async (req, res) => {
  try {
    const schedules = await updateTutorSchedules({
      tutorId: req.params.tutor_id,
      schedules: req.body.schedules,
      semesterId: req.body.semester_id,
    });
    return res.status(200).json({ msg: 'Schedules updated successfully', schedules });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

export const clearSchedules = async (req, res) => {
  try {
    await clearTutorSchedules({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id ?? req.body?.semester_id,
    });
    return res.status(200).json({ msg: 'Schedules cleared successfully', schedules: [] });
  } catch (error) {
    return sendServiceError(res, error);
  }
};
