// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  resolveSemesterId: vi.fn(),
  tutorCount: vi.fn(),
  tutorCourseCount: vi.fn(),
  sessionDetailCount: vi.fn(),
  sessionDetailFindAll: vi.fn(),
  userCount: vi.fn(),
  majorCount: vi.fn(),
  majorFindAll: vi.fn(),
  tutorSessionCount: vi.fn(),
  tutorSessionFindAll: vi.fn(),
  sessionFeedbackFindAll: vi.fn(),
  semesterFindByPk: vi.fn(),
  scheduleFindAll: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query } }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));
vi.mock('../../models/Tutor.js', () => ({ default: { count: mocks.tutorCount } }));
vi.mock('../../models/TutorCourse.js', () => ({ default: { count: mocks.tutorCourseCount } }));
vi.mock('../../models/SessionDetail.js', () => ({
  default: { count: mocks.sessionDetailCount, findAll: mocks.sessionDetailFindAll },
}));
vi.mock('../../models/User.js', () => ({ default: { count: mocks.userCount } }));
vi.mock('../../models/Major.js', () => ({
  default: { count: mocks.majorCount, findAll: mocks.majorFindAll },
}));
vi.mock('../../models/TutorSession.js', () => ({
  default: { count: mocks.tutorSessionCount, findAll: mocks.tutorSessionFindAll },
}));
vi.mock('../../models/SessionFeedback.js', () => ({ default: { findAll: mocks.sessionFeedbackFindAll } }));
vi.mock('../../models/Semester.js', () => ({ default: { findByPk: mocks.semesterFindByPk } }));
vi.mock('../../models/Course.js', () => ({ default: {} }));
vi.mock('../../models/Schedule.js', () => ({ default: { findAll: mocks.scheduleFindAll } }));

import {
  getReportSummary,
  getMajorSessions,
  getSessionsReport,
  getTutorsReport,
  getStudentsReport,
  getMajorsReport,
  getTopTutors,
} from '../reportService.js';
import { NotFoundError } from '../errors.js';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveSemesterId.mockResolvedValue(7);
});

describe('reportService semester resolution', () => {
  it('maps missing current semester to NotFoundError across handlers', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));

    await expect(getReportSummary({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getMajorSessions({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getSessionsReport({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getTutorsReport({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getStudentsReport({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getMajorsReport({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    await expect(getTopTutors({})).rejects.toEqual(new NotFoundError('No current semester is set'));
  });
});

describe('getReportSummary', () => {
  it('aggregates the five counters', async () => {
    mocks.tutorCount.mockResolvedValue(12);
    mocks.sessionDetailCount.mockResolvedValueOnce(40).mockResolvedValueOnce(5);
    mocks.tutorCourseCount.mockResolvedValue(18);
    mocks.userCount.mockResolvedValue(300);

    await expect(getReportSummary({ semesterId: '7' })).resolves.toEqual({
      tutors: 12,
      tutor_courses: 18,
      students: 300,
      completed_sessions: 40,
      pending_sessions: 5,
    });
  });
});

describe('getMajorSessions', () => {
  it('returns sessions per major', async () => {
    const rows = [{ major_name: 'Math', completed_sessions: 3 }];
    mocks.majorFindAll.mockResolvedValue(rows);

    await expect(getMajorSessions({ semesterId: '7' })).resolves.toBe(rows);
    expect(mocks.majorFindAll).toHaveBeenCalledWith(expect.objectContaining({
      group: ['Major.major_id'],
    }));
  });
});

describe('getSessionsReport', () => {
  it('computes completionRate, durations, and ratings', async () => {
    mocks.tutorSessionCount.mockResolvedValueOnce(10).mockResolvedValueOnce(8);
    mocks.query.mockResolvedValueOnce([[{ average_duration: '2.5' }]]);
    mocks.sessionFeedbackFindAll.mockResolvedValueOnce([{ avg_rating: 4.5 }]);
    mocks.tutorSessionFindAll.mockResolvedValue([]);

    await expect(getSessionsReport({ semesterId: 7 })).resolves.toMatchObject({
      sessionsAmount: 10,
      completionRate: 80,
      averageDuration: '2.50',
      averageRating: 4.5,
      weeklyData: [],
      hourlyData: [],
      completionData: [],
    });
  });

  it('uses safeQuery fallbacks when underlying queries fail', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.tutorSessionCount.mockRejectedValue(new Error('count failed'));
    mocks.query.mockRejectedValue(new Error('query failed'));
    mocks.sessionFeedbackFindAll.mockRejectedValue(new Error('rating failed'));
    mocks.tutorSessionFindAll.mockRejectedValue(new Error('find failed'));

    await expect(getSessionsReport({ semesterId: 7 })).resolves.toEqual({
      sessionsAmount: 0,
      completionRate: 0,
      averageDuration: '0.00',
      averageRating: 0,
      weeklyData: [],
      hourlyData: [],
      completionData: [],
      feedbackCounts: [],
    });
    err.mockRestore();
  });
});

describe('getTutorsReport', () => {
  it('computes tutor metrics', async () => {
    mocks.userCount.mockResolvedValue(4);
    mocks.tutorSessionCount.mockResolvedValue(10);
    mocks.query
      .mockResolvedValueOnce([[{ avg_rating_per_tutor: '4.25' }]])
      .mockResolvedValueOnce([[{ tutor_name: 'Jane', sessions_amount: 5 }]])
      .mockResolvedValueOnce([[{ tutor_name: 'Jane', total_hours: '10' }]]);
    mocks.tutorSessionFindAll.mockResolvedValue([{ total_hours: '25.5' }]);
    mocks.majorFindAll.mockResolvedValue([]);
    mocks.scheduleFindAll.mockResolvedValue([]);

    await expect(getTutorsReport({ semesterId: 7 })).resolves.toEqual({
      tutorsAmount: 4,
      avgSessionsPerTutor: '2.50',
      avgRatingPerTutor: '4.3',
      totalHours: '25.5',
      tutorsPerformance: [{ tutor_name: 'Jane', sessions_amount: 5 }],
      tutorsHours: [{ tutor_name: 'Jane', total_hours: '10' }],
      sessionsPerMajor: [],
      availabilityData: [],
    });
  });
});

describe('getStudentsReport', () => {
  it('computes student attendance, retention, and averages', async () => {
    mocks.userCount.mockResolvedValue(50);
    mocks.sessionDetailFindAll.mockResolvedValue([{ completed: '15', confirmed: '20' }]);
    mocks.query
      .mockResolvedValueOnce([[{ avg_sessions_per_student: '3.25' }]])
      .mockResolvedValueOnce([[{ retention_rate: '62.50' }]])
      .mockResolvedValueOnce([[{ course_name: 'Math' }]])
      .mockResolvedValueOnce([[{ one_time_students: 2, returning_students: 3 }]]);
    mocks.tutorSessionFindAll.mockResolvedValue([]);
    mocks.majorFindAll.mockResolvedValue([]);

    await expect(getStudentsReport({ semesterId: 7 })).resolves.toMatchObject({
      studentsAmount: 50,
      attendanceRate: '75.00',
      retentionRate: '62.50',
      avgSessionsPerStudent: '3.25',
      weeklyData: [],
      popularCourses: [{ course_name: 'Math' }],
      studentsByMajor: [],
      studentRetention: [{ one_time_students: 2, returning_students: 3 }],
    });
  });
});

describe('getMajorsReport', () => {
  it('computes major metrics', async () => {
    mocks.majorCount.mockResolvedValue(6);
    mocks.query
      .mockResolvedValueOnce([[{ avg_sessions_per_major: '5.556' }]])
      .mockResolvedValueOnce([[{ major_hours: '40.5' }]])
      .mockResolvedValueOnce([[{ avg_rating_per_major: '4.24' }]])
      .mockResolvedValueOnce([[{ major_name: 'Math', sessions_count: 5 }]])
      .mockResolvedValueOnce([[{ major_name: 'Math', sessions_count: 5 }]])
      .mockResolvedValueOnce([[{ major_name: 'Math', major_rating: 4.2 }]]);
    mocks.majorFindAll.mockResolvedValue([]);

    await expect(getMajorsReport({ semesterId: 7 })).resolves.toEqual({
      majorsCount: 6,
      avgSessionsPerMajor: '5.56',
      totalHours: 40.5,
      avgRatingPerMajor: '4.2',
      sessionsUsage: [{ major_name: 'Math', sessions_count: 5 }],
      tutorsByMajor: [],
      sessionsByMajor: [{ major_name: 'Math', sessions_count: 5 }],
      satisfactionByMajor: [{ major_name: 'Math', major_rating: 4.2 }],
    });
  });
});

describe('getTopTutors', () => {
  it('rejects a missing semester with NotFoundError', async () => {
    mocks.semesterFindByPk.mockResolvedValue(null);
    await expect(getTopTutors({ semesterId: 7 })).rejects.toEqual(new NotFoundError('Semester not found'));
  });

  it('uses last active week for a past semester and clamps limit to 10', async () => {
    mocks.semesterFindByPk.mockResolvedValue({
      semester_id: 7,
      semester_code: 'FA2025',
      start_date: '2020-01-06',
      weeks: 16,
    });
    mocks.query
      .mockResolvedValueOnce([[{ lastDate: '2020-04-15T12:00:00' }]])
      .mockResolvedValueOnce([[{ tutor_name: 'Jane Doe', total_hours: '12', sessions_done: 6 }]]);

    const result = await getTopTutors({ semesterId: 7, limit: '50' });

    expect(result.window.mode).toBe('last-week');
    expect(result.window.from).toBe('2020-04-13');
    expect(result.window.to).toBe('2020-04-19');
    expect(result.semester_code).toBe('FA2025');
    expect(result.tutors).toHaveLength(1);
    expect(mocks.query.mock.calls[1][1].replacements.limit).toBe(10);
  });

  it('returns an empty window when a semester has no dates or completed sessions', async () => {
    mocks.semesterFindByPk.mockResolvedValue({ semester_id: 7, semester_code: 'S26' });
    mocks.query.mockResolvedValueOnce([[{ lastDate: null }]]);

    await expect(getTopTutors({ semesterId: 7, limit: '-3' })).resolves.toEqual({
      tutors: [],
      window: { mode: 'last-week', from: null, to: null },
      semester_code: 'S26',
    });
  });
});
