import * as tutorService from '../services/tutorService.js';
import { sendServiceError } from './serviceErrorHandler.js';
import { ConflictError } from '../services/errors.js';

export const getTutors = async (req, res) => {
  try {
    const tutors = await tutorService.listTutors({ semesterId: req.query.semester_id });
    return res.status(201).json({ tutors });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal server error' });
  }
};

export const getTutorsByUser = async (req, res) => {
  try {
    const tutors = await tutorService.listTutorsByUser({
      userId: req.params.user_id,
      semesterId: req.query.semester_id,
    });
    return res.status(201).json({ tutors });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal server error' });
  }
};

export const addTutor = async (req, res) => {
  try {
    const tutors = await tutorService.createTutor({
      firstName: req.body.first_name,
      lastName: req.body.last_name,
      email: req.body.email,
      kuId: req.body.id,
      majorId: req.body.major,
      phoneNumber: req.body.phone_number,
      courseIds: req.body.class_option,
      schedules: req.body.schedule,
    });
    return res.status(201).json({ msg: 'Tutor added successfully', tutors });
  } catch (error) {
    if (error instanceof ConflictError) {
      return res.status(400).json({ error: 'Duplicate entry', message: error.message });
    }
    console.error(error);
    return res.status(500).json({ error: 'Internal Server Error', message: error.message });
  }
};

export const getTutorById = async (req, res) => {
  try {
    const tutor_info = await tutorService.getTutorById({ tutorId: req.params.tutor_id });
    return res.status(200).json({ tutor_info });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal server error' });
  }
};

export const updateTutorCourses = async (req, res) => {
  try {
    const courses = await tutorService.updateTutorCourses({
      tutorId: req.params.tutor_id,
      courseIds: req.body.course_ids,
      semesterId: req.body.semester_id,
    });
    return res.status(200).json({ msg: 'Tutor courses updated successfully', courses });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal server error' });
  }
};
