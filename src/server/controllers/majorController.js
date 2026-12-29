import {
  listMajors,
  createMajor,
  updateMajor as updateMajorRecord,
  deleteMajor as deleteMajorRecord,
} from '../services/majorService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getMajors = async (req, res) => {
  try {
    const majors = await listMajors();
    return res.status(200).json({ majors });
  } catch (error) {
    return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage: 'An error occurred while fetching majors' });
  }
};

export const addMajor = async (req, res) => {
  try {
    const major = await createMajor({ majorName: req.body.major_name });
    return res.status(201).json({ msg: 'Major added successfully', major });
  } catch (error) {
    return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage: 'An error occurred while adding the major' });
  }
};

export const updateMajor = async (req, res) => {
  try {
    const major = await updateMajorRecord({
      majorId: req.params.major_id,
      majorName: req.body.major_name,
    });
    return res.status(200).json({ msg: 'Major updated successfully', major });
  } catch (error) {
    return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage: 'An error occurred while updating the major' });
  }
};

export const deleteMajor = async (req, res) => {
  try {
    await deleteMajorRecord({ majorId: req.params.major_id });
    return res.status(200).json({ msg: 'Major deleted successfully' });
  } catch (error) {
    return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage: 'An error occurred while deleting the major' });
  }
};
