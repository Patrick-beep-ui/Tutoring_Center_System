// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/userService.js');

import * as userService from '../../services/userService.js';
import {
  getUsers,
  getUser,
  editUser,
  getUserById,
  getUserCourses,
  updateStudentCourses,
} from '../usersController.js';
import { NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/users', getUsers);
  server.get('/users/:user_id/courses/:ku_id', getUserCourses);
  server.put('/users/:user_id/courses', updateStudentCourses);
  server.get('/users/:user_id', getUser);
  server.put('/users/:user_id', editUser);
  server.get('/users/:user_id/by-id', getUserById);
  return server;
}

describe('usersController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns users with status 201', async () => {
    vi.mocked(userService.listUsers).mockResolvedValue([{ user_id: 1 }]);

    const res = await request(app()).get('/users');

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ users: [{ user_id: 1 }] });
  });

  it('returns a user from getUser', async () => {
    vi.mocked(userService.getUser).mockResolvedValue({ user_id: 1 });

    const res = await request(app()).get('/users/1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { user_id: 1 } });
    expect(userService.getUser).toHaveBeenCalledWith({ userId: '1' });
  });

  it('edits a user including phone_number', async () => {
    vi.mocked(userService.editUser).mockResolvedValue({ user_id: 1, first_name: 'New' });

    const res = await request(app()).put('/users/1').send({
      first_name: 'New',
      phone_number: '222',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'User updated successfully', user: { user_id: 1, first_name: 'New' } });
    expect(userService.editUser).toHaveBeenCalledWith({
      userId: '1',
      first_name: 'New',
      last_name: undefined,
      email: undefined,
      phone_number: '222',
    });
  });

  it('returns a user by id', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue({ user_id: 1 });

    const res = await request(app()).get('/users/1/by-id');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { user_id: 1 } });
  });

  it('returns user courses', async () => {
    vi.mocked(userService.listUserCourses).mockResolvedValue([{ course_id: 4 }]);

    const res = await request(app()).get('/users/5/courses/KU001?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userCourses: [{ course_id: 4 }] });
    expect(userService.listUserCourses).toHaveBeenCalledWith({
      userId: '5',
      kuId: 'KU001',
      semesterId: '7',
    });
  });

  it('updates student courses', async () => {
    vi.mocked(userService.updateStudentCourses).mockResolvedValue([{ course_id: 4 }]);

    const res = await request(app()).put('/users/5/courses').send({
      course_ids: [4],
      semester_id: '7',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Student courses updated successfully', courses: [{ course_id: 4 }] });
  });

  it('preserves each handler error contract', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(userService.getUser).mockRejectedValueOnce(new NotFoundError('User not found'))
      .mockRejectedValueOnce(new Error('boom'));
    vi.mocked(userService.getUserById).mockRejectedValueOnce(new Error('boom'));
    vi.mocked(userService.listUserCourses)
      .mockRejectedValueOnce(new NotFoundError('No current semester is set'))
      .mockRejectedValueOnce(new Error('boom'));
    vi.mocked(userService.updateStudentCourses)
      .mockRejectedValueOnce(new ValidationError('course_ids must be an array'))
      .mockRejectedValueOnce(new NotFoundError('Student not found'))
      .mockRejectedValueOnce(new Error('boom'));

    let res = await request(app()).get('/users/1');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'User not found' });

    res = await request(app()).get('/users/1');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Server error' });

    res = await request(app()).get('/users/1/by-id');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal Server Error' });

    res = await request(app()).get('/users/5/courses/KU001');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No current semester is set' });

    res = await request(app()).get('/users/5/courses/KU001');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal Server Error' });

    res = await request(app()).put('/users/5/courses').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'course_ids must be an array' });

    res = await request(app()).put('/users/5/courses').send({});
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Student not found' });

    res = await request(app()).put('/users/5/courses').send({});
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });

    err.mockRestore();
  });
});
