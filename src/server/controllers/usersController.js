import * as userService from '../services/userService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export const getUsers = async (req, res) => {
  try {
    const users = await userService.listUsers();
    return res.status(201).json({ users });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Server error' });
  }
};

export const getUser = async (req, res) => {
  try {
    const user = await userService.getUser({ userId: req.params.user_id });
    return res.status(200).json({ user });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Server error' });
  }
};

export const editUser = async (req, res) => {
  try {
    const { first_name, last_name, email, phone_number } = req.body;
    const user = await userService.editUser({
      userId: req.params.user_id,
      first_name,
      last_name,
      email,
      phone_number,
    });
    return res.status(200).json({ message: 'User updated successfully', user });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Server error' });
  }
};

export const getUserById = async (req, res) => {
  try {
    const user = await userService.getUserById({ userId: req.params.user_id });
    return res.status(200).json({ user });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal Server Error' });
  }
};

export const getUserCourses = async (req, res) => {
  try {
    const userCourses = await userService.listUserCourses({
      userId: req.params.user_id,
      kuId: req.params.ku_id,
      semesterId: req.query.semester_id,
    });
    return res.status(200).json({ userCourses });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal Server Error' });
  }
};

export const updateStudentCourses = async (req, res) => {
  try {
    const courses = await userService.updateStudentCourses({
      userId: req.params.user_id,
      courseIds: req.body.course_ids,
      semesterId: req.body.semester_id,
    });
    return res.status(200).json({ msg: 'Student courses updated successfully', courses });
  } catch (error) {
    return sendServiceError(res, error, { fallbackMessage: 'Internal server error' });
  }
};
