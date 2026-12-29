// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/reportService.js');

import * as reportService from '../../services/reportService.js';
import {
  getReportData,
  getMajorSessions,
  getSessionsReport,
  getTutorsReport,
  getStudentsReport,
  getMajorsReport,
  getTopTutors,
} from '../reportsController.js';
import { NotFoundError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/reports', getReportData);
  server.get('/reports/major-sessions', getMajorSessions);
  server.get('/reports/sessions', getSessionsReport);
  server.get('/reports/tutors', getTutorsReport);
  server.get('/reports/students', getStudentsReport);
  server.get('/reports/majors', getMajorsReport);
  server.get('/reports/top-tutors', getTopTutors);
  return server;
}

describe('reportsController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns report summary wrapped in report', async () => {
    const report = { tutors: 5, tutor_courses: 10, students: 50, completed_sessions: 20, pending_sessions: 3 };
    vi.mocked(reportService.getReportSummary).mockResolvedValue(report);

    const res = await request(app()).get('/reports?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ report });
    expect(reportService.getReportSummary).toHaveBeenCalledWith({ semesterId: '7' });
  });

  it('returns major sessions wrapped in sessions', async () => {
    vi.mocked(reportService.getMajorSessions).mockResolvedValue([{ major_name: 'Math' }]);

    const res = await request(app()).get('/reports/major-sessions?semester_id=7');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sessions: [{ major_name: 'Math' }] });
  });

  it.each([
    ['/reports/sessions', 'getSessionsReport'],
    ['/reports/tutors', 'getTutorsReport'],
    ['/reports/students', 'getStudentsReport'],
    ['/reports/majors', 'getMajorsReport'],
  ])('passes through payload from %s', async (path, method) => {
    const payload = { metric: 1 };
    vi.mocked(reportService[method]).mockResolvedValue(payload);

    const res = await request(app()).get(`${path}?semester_id=7`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(payload);
    expect(reportService[method]).toHaveBeenCalledWith({ semesterId: '7' });
  });

  it('passes limit to getTopTutors and returns its shape', async () => {
    const payload = { tutors: [], window: { mode: 'last-week', from: null, to: null }, semester_code: 'FA25' };
    vi.mocked(reportService.getTopTutors).mockResolvedValue(payload);

    const res = await request(app()).get('/reports/top-tutors?semester_id=7&limit=5');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(payload);
    expect(reportService.getTopTutors).toHaveBeenCalledWith({ semesterId: '7', limit: '5' });
  });

  it('maps NotFoundError to 404 and unexpected errors to 500', async () => {
    vi.mocked(reportService.getReportSummary)
      .mockRejectedValueOnce(new NotFoundError('No current semester is set'))
      .mockRejectedValueOnce(new Error('boom'));
    vi.mocked(reportService.getTopTutors).mockRejectedValueOnce(new NotFoundError('Semester not found'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    let res = await request(app()).get('/reports');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No current semester is set' });

    res = await request(app()).get('/reports');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });

    res = await request(app()).get('/reports/top-tutors');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Semester not found' });

    err.mockRestore();
  });
});
