import * as semesterService from '../services/semesterService.js';
import { sendServiceError } from './serviceErrorHandler.js';

function handleError(res, error, fallbackMessage) {
  return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage });
}

export const getSemesters = async (req, res) => {
  try {
    const terms = await semesterService.listSemesters();
    return res.status(200).json({ terms });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching semesters');
  }
};

export const addSemester = async (req, res) => {
  try {
    const term = await semesterService.createSemester({
      semesterType: req.body.semester_type,
      semesterCode: req.body.semester_code,
      semesterYear: req.body.semester_year,
      weeks: req.body.weeks,
      startDate: req.body.start_date,
    });
    return res.status(200).json({ msg: 'Term saved successfully', term });
  } catch (error) {
    return handleError(res, error, 'An error occurred while adding the semester');
  }
};

export const getCurrentSemester = async (req, res) => {
  try {
    const currentSemester = await semesterService.getCurrentSemester();
    return res.status(200).json({ currentSemester });
  } catch (error) {
    return handleError(res, error, 'Server error');
  }
};

export const setCurrentSemester = async (req, res) => {
  try {
    const term = await semesterService.setCurrentSemester({ semesterId: req.params.semester_id });
    return res.status(200).json({
      msg: `${term.semester_type} ${term.semester_year} is now the current semester`,
      term,
    });
  } catch (error) {
    return handleError(res, error, 'An error occurred while setting the current semester');
  }
};

export const deleteSemester = async (req, res) => {
  try {
    await semesterService.deleteSemester({ semesterId: req.params.semester_id });
    return res.status(200).json({ msg: 'Semester deleted successfully' });
  } catch (error) {
    return handleError(res, error, 'An error occurred while deleting the semester');
  }
};

export const copySemesterFrom = async (req, res) => {
  try {
    const { target, source, copied } = await semesterService.copySemesterRoster({
      targetId: req.params.semester_id,
      sourceId: req.params.source_id,
      options: req.body || {},
    });
    return res.status(200).json({
      msg: `Rosters copied from ${source.semester_type} ${source.semester_year} to ${target.semester_type} ${target.semester_year}`,
      copied,
    });
  } catch (error) {
    return handleError(res, error, 'An error occurred while copying the semester rosters');
  }
};
