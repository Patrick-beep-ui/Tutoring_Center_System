import { listStudents } from '../services/studentService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getStudents = async (req, res) => {
  try {
    const students = await listStudents({ semesterId: req.query.semester_id });
    return res.json({ students });
  } catch (error) {
    return sendServiceError(res, error);
  }
};
