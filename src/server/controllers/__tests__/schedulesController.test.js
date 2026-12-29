// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/scheduleService.js');

import * as scheduleService from '../../services/scheduleService.js';
import { getAllSchedules, getSchedules, updateSchedules, clearSchedules } from '../schedulesController.js';
import { NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/schedules', getAllSchedules);
  server.get('/schedules/:tutor_id', getSchedules);
  server.put('/schedules/:tutor_id', updateSchedules);
  server.delete('/schedules/:tutor_id', clearSchedules);
  return server;
}

describe('schedulesController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns all schedules from the service', async () => {
    vi.mocked(scheduleService.listAllSchedules).mockResolvedValue([{ schedule_id: 1 }]);

    const res = await request(app()).get('/schedules?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ schedules: [{ schedule_id: 1 }] });
    expect(scheduleService.listAllSchedules).toHaveBeenCalledWith({ semesterId: '7' });
  });

  it('returns tutor schedules from the service', async () => {
    vi.mocked(scheduleService.listTutorSchedules).mockResolvedValue([{ schedule_id: 2 }]);

    const res = await request(app()).get('/schedules/3?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ schedules: [{ schedule_id: 2 }] });
    expect(scheduleService.listTutorSchedules).toHaveBeenCalledWith({ tutorId: '3', semesterId: '7' });
  });

  it('updates schedules with the updated list', async () => {
    const rows = [{ schedule_id: 9 }];
    vi.mocked(scheduleService.updateTutorSchedules).mockResolvedValue(rows);

    const res = await request(app()).put('/schedules/3').send({
      semester_id: '7',
      schedules: [{ days: ['Monday'], start_time: '09:00', end_time: '11:00' }],
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Schedules updated successfully', schedules: rows });
    expect(scheduleService.updateTutorSchedules).toHaveBeenCalledWith({
      tutorId: '3',
      semesterId: '7',
      schedules: [{ days: ['Monday'], start_time: '09:00', end_time: '11:00' }],
    });
  });

  it('clears schedules with an empty list', async () => {
    vi.mocked(scheduleService.clearTutorSchedules).mockResolvedValue(undefined);

    const res = await request(app()).delete('/schedules/3?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Schedules cleared successfully', schedules: [] });
    expect(scheduleService.clearTutorSchedules).toHaveBeenCalledWith({ tutorId: '3', semesterId: '7' });
  });

  it('prefers query semester over body semester on clear', async () => {
    vi.mocked(scheduleService.clearTutorSchedules).mockResolvedValue(undefined);

    await request(app()).delete('/schedules/3?semester_id=7').send({ semester_id: 9 });

    expect(scheduleService.clearTutorSchedules).toHaveBeenCalledWith({ tutorId: '3', semesterId: '7' });
  });

  it.each([
    [NotFoundError, 'No current semester is set', 404],
    [NotFoundError, 'Tutor not found', 404],
    [ValidationError, 'schedules must be an array', 400],
  ])('maps %s to %i with error key', async (ErrorType, message, status) => {
    vi.mocked(scheduleService.updateTutorSchedules).mockRejectedValueOnce(new ErrorType(message));

    const res = await request(app()).put('/schedules/3').send({ schedules: [] });

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: message });
  });

  it('returns 500 for unexpected errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(scheduleService.listAllSchedules).mockRejectedValue(new Error('boom'));

    const res = await request(app()).get('/schedules');

    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });
});
