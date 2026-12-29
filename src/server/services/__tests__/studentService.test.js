// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  resolveSemesterId: vi.fn(),
}));

vi.mock('../../connection.js', () => ({
  default: { query: mocks.query, QueryTypes: { SELECT: 'SELECT' } },
}));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: mocks.resolveSemesterId }));

import { listStudents } from '../studentService.js';
import { NotFoundError } from '../errors.js';

describe('listStudents', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveSemesterId.mockResolvedValue(7);
  });

  it('resolves the semester and returns the student query rows', async () => {
    const rows = [{ student_name: 'Jane Doe', student_id: 'KU001' }];
    mocks.query.mockResolvedValue(rows);

    await expect(listStudents({ semesterId: '7' })).resolves.toBe(rows);

    expect(mocks.resolveSemesterId).toHaveBeenCalledWith('7');
    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, options] = mocks.query.mock.calls[0];
    expect(sql).toContain("u.role = 'student'");
    expect(sql).toContain("tc.status = 'Received' AND tc.semester_id = :semester_id");
    expect(options).toEqual({ replacements: { semester_id: 7 }, type: 'SELECT' });
  });

  it('maps a missing current semester to NotFoundError', async () => {
    mocks.resolveSemesterId.mockRejectedValue(new Error('No current semester is set'));

    await expect(listStudents({})).rejects.toEqual(new NotFoundError('No current semester is set'));
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('propagates unexpected semester resolution errors', async () => {
    const failure = new Error('db down');
    mocks.resolveSemesterId.mockRejectedValue(failure);

    await expect(listStudents({})).rejects.toBe(failure);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
