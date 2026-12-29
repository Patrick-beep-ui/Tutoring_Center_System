import {
  listCourses,
  listSemesterCourses,
  getCatalogWithSemesterFlag as getCourseCatalog,
  listCoursesByUser,
  listCoursesByMajor,
  createCourse,
  addCourseToSemester as addSemesterCourse,
  removeCourseFromSemester as removeSemesterCourse,
  listTutorCourses,
} from '../services/courseService.js';
import { NotFoundError } from '../services/errors.js';
import { sendServiceError } from './serviceErrorHandler.js';

function handleError(res, error, fallbackMessage) {
  return sendServiceError(res, error, { messageKey: 'msg', fallbackMessage });
}

export const getCourses = async (req, res) => {
  try {
    const courses = await listCourses();
    return res.status(200).json({ courses });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching courses');
  }
};

export const getSemesterCourses = async (req, res) => {
  try {
    const courses = await listSemesterCourses({ semesterId: req.params.semester_id });
    return res.status(200).json({ courses });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching semester courses');
  }
};

export const getCatalogWithSemesterFlag = async (req, res) => {
  try {
    const courses = await getCourseCatalog({ semesterId: req.query.semester_id });
    return res.status(200).json({ courses });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching the course catalog');
  }
};

export const getCoursesByUser = async (req, res) => {
  try {
    const courses = await listCoursesByUser({ userId: req.params.user_id });
    return res.status(200).json({ courses });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching user courses');
  }
};

export const getCoursesByMajor = async (req, res) => {
  try {
    const courses = await listCoursesByMajor({ majorId: req.params.major_id });
    if (courses === undefined) return;
    return res.status(200).json({ courses });
  } catch (error) {
    return handleError(res, error, 'An error occurred while fetching courses by major');
  }
};

export const addCourse = async (req, res) => {
  try {
    const course = await createCourse({
      className: req.body.class_name,
      courseCode: req.body.course_code,
      courseCredits: req.body.course_credits,
      majorId: req.body.major_id,
    });
    return res.status(201).json({ msg: 'Course added successfully', course });
  } catch (error) {
    return handleError(res, error, 'Internal server error');
  }
};

export const addCourseToSemester = async (req, res) => {
  try {
    const { created } = await addSemesterCourse({
      courseId: req.params.course_id,
      semesterId: req.params.semester_id,
    });
    if (!created) {
      return res.status(200).json({ msg: 'Course is already in this semester roster' });
    }
    return res.status(201).json({ msg: 'Course added to semester roster' });
  } catch (error) {
    return handleError(res, error, 'An error occurred while adding the course to the semester');
  }
};

export const removeCourseFromSemester = async (req, res) => {
  try {
    await removeSemesterCourse({
      courseId: req.params.course_id,
      semesterId: req.params.semester_id,
    });
    return res.status(200).json({ msg: 'Course removed from semester roster' });
  } catch (error) {
    return handleError(res, error, 'An error occurred while removing the course from the semester');
  }
};

export const getTutorCourses = async (req, res) => {
  try {
    const tutor_classes = await listTutorCourses({
      tutorId: req.params.tutor_id,
      semesterId: req.query.semester_id,
    });
    if (tutor_classes === undefined) return;
    return res.status(200).json({ tutor_classes });
  } catch (error) {
    return sendServiceError(res, error, {
      messageKey: error instanceof NotFoundError ? 'msg' : 'error',
      fallbackMessage: 'Internal server error',
    });
  }
};
