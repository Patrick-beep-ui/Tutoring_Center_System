// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import connection from '../../connection.js';

const mocks = vi.hoisted(() => ({
  detailFindByPk: vi.fn(),
  detailUpdate: vi.fn(),
  tokenHas: vi.fn(),
  tokenDelete: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: vi.fn(), transaction: vi.fn() } }));
vi.mock('../../models/SessionDetail.js', () => ({ default: { findByPk: mocks.detailFindByPk } }));
vi.mock('../../models/SessionStudent.js', () => ({ default: { bulkCreate: vi.fn() } }));
vi.mock('../../models/TutorSession.js', () => ({ default: { findByPk: vi.fn(), create: vi.fn() } }));
vi.mock('../../models/Tutor.js', () => ({ default: { findByPk: vi.fn() } }));
vi.mock('../../models/User.js', () => ({ default: { findByPk: vi.fn(), findOne: vi.fn() } }));
vi.mock('../../models/Course.js', () => ({ default: { findByPk: vi.fn(), findOne: vi.fn() } }));
vi.mock('../../models/Semester.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../../mail.js', () => ({ sendSessionCancelationEmail: vi.fn(), sendSessionRequestEmail: vi.fn() }));
vi.mock('../../utils/currentSemester.js', () => ({ resolveSemesterId: vi.fn() }));
vi.mock('../../utils/tokenStore.js', () => ({
  tokenStore: { add: vi.fn(), has: mocks.tokenHas, delete: mocks.tokenDelete },
}));

import { acceptSessionRequest } from '../calendarSessionService.js';
import { ValidationError } from '../errors.js';

describe('acceptSessionRequest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connection.transaction.mockImplementation(async (callback) => callback({}));
    process.env.SESSION_SECRET = 'calendar-service-test-secret';
  });

  it('rejects a missing action token before accessing persistence', async () => {
    await expect(acceptSessionRequest({ sessionId: '8' })).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.detailFindByPk).not.toHaveBeenCalled();
  });

  it('updates the session before consuming a valid action token', async () => {
    const token = jwt.sign({ sid: 8, tutor_id: 3 }, process.env.SESSION_SECRET);
    const update = vi.fn().mockResolvedValue(undefined);
    mocks.tokenHas.mockReturnValue(true);
    mocks.detailFindByPk.mockResolvedValue({ update });

    await acceptSessionRequest({ sessionId: '8', token });

    expect(update).toHaveBeenCalledWith({ session_status: 'scheduled' }, { transaction: {} });
    expect(mocks.tokenDelete).toHaveBeenCalledWith(token);
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(mocks.tokenDelete.mock.invocationCallOrder[0]);
  });
});
