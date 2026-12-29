// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryTypes } from 'sequelize';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  save: vi.fn(),
  findByPk: vi.fn(),
}));

vi.mock('../../connection.js', () => ({ default: { query: mocks.query, transaction: mocks.transaction } }));
vi.mock('../../models/Comment.js', () => ({
  default: Object.assign(
    vi.fn().mockImplementation(function CommentModel(values) {
      this.session_id = values.session_id;
      this.user_id = values.user_id;
      this.content = values.content;
      this.save = mocks.save;
    }),
    { findByPk: mocks.findByPk },
  ),
}));

import Comment from '../../models/Comment.js';
import { listComments, addComment, deleteComment } from '../commentService.js';
import { NotFoundError, ValidationError } from '../errors.js';

let transaction;

beforeEach(() => {
  vi.clearAllMocks();
  transaction = { commit: vi.fn(), rollback: vi.fn() };
  mocks.transaction.mockImplementation(async (callback) => {
    try {
      const result = await callback(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  });
});

describe('commentService', () => {
  it('lists comments for a valid session id without a transaction', async () => {
    const rows = [{ comment_id: 1, comment: 'Nice work' }];
    mocks.query.mockResolvedValue(rows);

    await expect(listComments({ sessionId: '5' })).resolves.toBe(rows);

    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('WHERE c.session_id = :session_id'), {
      type: QueryTypes.SELECT,
      replacements: { session_id: '5' },
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('returns undefined when session id is absent', async () => {
    await expect(listComments({})).resolves.toBeUndefined();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it.each([listComments, addComment])('validates session id before persistence', async (operation) => {
    await expect(operation({ sessionId: 'abc', userId: 2, content: 'hi' }))
      .rejects.toEqual(new ValidationError('Invalid tutor ID'));
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(Comment).not.toHaveBeenCalled();
  });

  it('saves then reads comments inside a transaction', async () => {
    const rows = [{ comment_id: 1, comment: 'Hi' }];
    mocks.query.mockResolvedValue(rows);
    mocks.save.mockResolvedValue(undefined);

    await expect(addComment({ sessionId: '5', userId: 2, content: 'Hi' })).resolves.toBe(rows);

    expect(Comment).toHaveBeenCalledWith({ session_id: '5', user_id: 2, content: 'Hi' });
    expect(mocks.save.mock.calls[0][0]).toEqual({ transaction });
    expect(mocks.query.mock.calls[0][0]).toContain('WHERE c.session_id = :session_id');
    expect(mocks.query.mock.calls[0][1]).toEqual({
      type: QueryTypes.SELECT,
      replacements: { session_id: '5' },
      transaction,
    });
    expect(mocks.save.mock.invocationCallOrder[0]).toBeLessThan(mocks.query.mock.invocationCallOrder[0]);
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rolls back a failed save', async () => {
    const failure = new Error('save failed');
    mocks.save.mockRejectedValue(failure);

    await expect(addComment({ sessionId: '5', userId: 2, content: 'Hi' })).rejects.toBe(failure);
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('deletes a comment in a transaction', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    mocks.findByPk.mockResolvedValue({ comment_id: 3, destroy });

    await expect(deleteComment({ commentId: 3 })).resolves.toBeUndefined();
    expect(mocks.findByPk).toHaveBeenCalledWith(3, { transaction });
    expect(destroy).toHaveBeenCalledWith({ transaction });
    expect(transaction.commit).toHaveBeenCalledOnce();
  });

  it('rejects a missing comment and rolls back', async () => {
    mocks.findByPk.mockResolvedValue(null);

    await expect(deleteComment({ commentId: 99 })).rejects.toEqual(new NotFoundError('Comment not found'));
    expect(transaction.rollback).toHaveBeenCalledOnce();
    expect(transaction.commit).not.toHaveBeenCalled();
  });
});
