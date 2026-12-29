// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/majorService.js');

import * as majorService from '../../services/majorService.js';
import { getMajors, addMajor, updateMajor, deleteMajor } from '../majorController.js';
import { ConflictError, NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/majors', getMajors);
  server.post('/majors', addMajor);
  server.put('/majors/:major_id', updateMajor);
  server.delete('/majors/:major_id', deleteMajor);
  return server;
}

describe('majorController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists majors', async () => {
    vi.mocked(majorService.listMajors).mockResolvedValue([{ major_id: 1, major_name: 'Mathematics' }]);

    const res = await request(app()).get('/majors');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ majors: [{ major_id: 1, major_name: 'Mathematics' }] });
  });

  it('creates a major', async () => {
    vi.mocked(majorService.createMajor).mockResolvedValue({ major_id: 2, major_name: 'Physics' });

    const res = await request(app()).post('/majors').send({ major_name: 'Physics' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ msg: 'Major added successfully', major: { major_id: 2, major_name: 'Physics' } });
    expect(majorService.createMajor).toHaveBeenCalledWith({ majorName: 'Physics' });
  });

  it('updates a major', async () => {
    vi.mocked(majorService.updateMajor).mockResolvedValue({ major_id: 1, major_name: 'Revised' });

    const res = await request(app()).put('/majors/1').send({ major_name: 'Revised' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Major updated successfully', major: { major_id: 1, major_name: 'Revised' } });
    expect(majorService.updateMajor).toHaveBeenCalledWith({ majorId: '1', majorName: 'Revised' });
  });

  it('deletes a major', async () => {
    vi.mocked(majorService.deleteMajor).mockResolvedValue(undefined);

    const res = await request(app()).delete('/majors/1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Major deleted successfully' });
    expect(majorService.deleteMajor).toHaveBeenCalledWith({ majorId: '1' });
  });

  it.each([
    [ValidationError, 'Major name is required', 400],
    [NotFoundError, 'Major not found', 404],
    [ConflictError, 'A major with that name already exists', 409],
  ])('maps %s to %i with msg key', async (ErrorType, message, status) => {
    vi.mocked(majorService.updateMajor).mockRejectedValueOnce(new ErrorType(message));

    const res = await request(app()).put('/majors/1').send({ major_name: 'Physics' });

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ msg: message });
  });

  it('maps duplicate creation and unexpected failures', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(majorService.createMajor)
      .mockRejectedValueOnce(new ConflictError('This major already exists'))
      .mockRejectedValueOnce(new Error('boom'));

    let res = await request(app()).post('/majors').send({ major_name: 'Physics' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ msg: 'This major already exists' });

    res = await request(app()).post('/majors').send({ major_name: 'Physics' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ msg: 'An error occurred while adding the major' });
    err.mockRestore();
  });
});
