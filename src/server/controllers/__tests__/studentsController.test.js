// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/studentService.js');

import * as studentService from '../../services/studentService.js';
import { getStudents } from '../studentsController.js';

function app() {
  const server = express();
  server.get('/students', getStudents);
  return server;
}

describe('studentsController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns students from the service with the requested semester', async () => {
    vi.mocked(studentService.listStudents).mockResolvedValue([{ student_id: 'KU001' }]);

    const res = await request(app()).get('/students?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ students: [{ student_id: 'KU001' }] });
    expect(studentService.listStudents).toHaveBeenCalledWith({ semesterId: '7' });
  });

  it('passes no semester when omitted', async () => {
    vi.mocked(studentService.listStudents).mockResolvedValue([]);

    const res = await request(app()).get('/students');

    expect(res.status).toBe(200);
    expect(studentService.listStudents).toHaveBeenCalledWith({ semesterId: undefined });
  });

  it('maps service not-found errors to 404', async () => {
    const { NotFoundError } = await import('../../services/errors.js');
    vi.mocked(studentService.listStudents).mockRejectedValueOnce(new NotFoundError('No current semester is set'));

    const res = await request(app()).get('/students');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No current semester is set' });
  });

  it('returns 500 for unexpected errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(studentService.listStudents).mockRejectedValue(new Error('boom'));

    const res = await request(app()).get('/students');

    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });
});
