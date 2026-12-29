// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/tutorService.js');

import * as tutorService from '../../services/tutorService.js';
import { getTutors, getTutorsByUser, addTutor, getTutorById, updateTutorCourses } from '../tutorsController.js';
import { ConflictError, NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/tutors/user/:user_id', getTutorsByUser);
  server.put('/tutors/:tutor_id/courses', updateTutorCourses);
  server.get('/tutors/:tutor_id', getTutorById);
  server.get('/tutors', getTutors);
  server.post('/tutors', addTutor);
  return server;
}

describe('tutorsController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns tutors with 201', async () => {
    vi.mocked(tutorService.listTutors).mockResolvedValue([{ tutor_id: 'KU001' }]);

    const res = await request(app()).get('/tutors?semester_id=7');

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ tutors: [{ tutor_id: 'KU001' }] });
    expect(tutorService.listTutors).toHaveBeenCalledWith({ semesterId: '7' });
  });

  it('returns tutors by user with 201', async () => {
    vi.mocked(tutorService.listTutorsByUser).mockResolvedValue([{ tutor_id: 'KU002' }]);

    const res = await request(app()).get('/tutors/user/5?semester_id=7');

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ tutors: [{ tutor_id: 'KU002' }] });
    expect(tutorService.listTutorsByUser).toHaveBeenCalledWith({ userId: '5', semesterId: '7' });
  });

  it('maps missing current semester on listTutors to legacy 500, not 404', async () => {
    vi.mocked(tutorService.listTutors).mockRejectedValue(new Error('No current semester is set'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app()).get('/tutors');

    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });

  it('adds a tutor and passes mapped body fields', async () => {
    vi.mocked(tutorService.createTutor).mockResolvedValue([{ tutor_id: 21 }]);

    const res = await request(app()).post('/tutors').send({
      first_name: 'Jane',
      last_name: 'Doe',
      email: 'jane@example.com',
      id: 'KU001',
      major: 2,
      phone_number: '123',
      class_option: [4],
      schedule: [{ days: ['Monday'], start_time: '09:00', end_time: '11:00' }],
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ msg: 'Tutor added successfully', tutors: [{ tutor_id: 21 }] });
    expect(tutorService.createTutor).toHaveBeenCalledWith({
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      kuId: 'KU001',
      majorId: 2,
      phoneNumber: '123',
      courseIds: [4],
      schedules: [{ days: ['Monday'], start_time: '09:00', end_time: '11:00' }],
    });
  });

  it('maps duplicate tutor error to 400 with Duplicate entry payload', async () => {
    vi.mocked(tutorService.createTutor).mockRejectedValueOnce(
      new ConflictError('The value "jane@example.com" already exists.'),
    );

    const res = await request(app()).post('/tutors').send({ email: 'jane@example.com' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'Duplicate entry',
      message: 'The value "jane@example.com" already exists.',
    });
  });

  it('maps unexpected addTutor failure to 500 with message', async () => {
    vi.mocked(tutorService.createTutor).mockRejectedValueOnce(new Error('insert failed'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app()).post('/tutors').send({});

    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal Server Error', message: 'insert failed' });
  });

  it('returns tutor info from getTutorById', async () => {
    vi.mocked(tutorService.getTutorById).mockResolvedValue([{ tutor_id: 'KU003' }]);

    const res = await request(app()).get('/tutors/KU003');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tutor_info: [{ tutor_id: 'KU003' }] });
    expect(tutorService.getTutorById).toHaveBeenCalledWith({ tutorId: 'KU003' });
  });

  it('updates tutor courses and preserves error contracts', async () => {
    vi.mocked(tutorService.updateTutorCourses).mockResolvedValueOnce([{ course_id: 4 }]);
    let res = await request(app()).put('/tutors/3/courses').send({ course_ids: [4], semester_id: '7' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Tutor courses updated successfully', courses: [{ course_id: 4 }] });

    vi.mocked(tutorService.updateTutorCourses)
      .mockRejectedValueOnce(new ValidationError('course_ids must be an array'))
      .mockRejectedValueOnce(new NotFoundError('Tutor not found'))
      .mockRejectedValueOnce(new NotFoundError('No current semester is set'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    res = await request(app()).put('/tutors/3/courses').send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'course_ids must be an array' });

    res = await request(app()).put('/tutors/3/courses').send({ course_ids: [] });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Tutor not found' });

    res = await request(app()).put('/tutors/3/courses').send({ course_ids: [] });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No current semester is set' });
    err.mockRestore();
  });
});
