// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../services/commentService.js');

import * as commentService from '../../services/commentService.js';
import { getComments, addComment, deleteComment } from '../commentsController.js';
import { NotFoundError, ValidationError } from '../../services/errors.js';

function app() {
  const server = express();
  server.use(express.json());
  server.get('/comments/:session_id', getComments);
  server.post('/comments/:session_id', addComment);
  server.delete('/comments/:session_id/:comment_id', deleteComment);
  return server;
}

describe('commentsController', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns comments from the service', async () => {
    vi.mocked(commentService.listComments).mockResolvedValue([{ comment_id: 1 }]);

    const res = await request(app()).get('/comments/5');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ comments: [{ comment_id: 1 }] });
    expect(commentService.listComments).toHaveBeenCalledWith({ sessionId: '5' });
  });

  it('adds a comment and returns the refreshed list', async () => {
    vi.mocked(commentService.addComment).mockResolvedValue([{ comment_id: 2 }]);

    const res = await request(app()).post('/comments/5').send({ user_id: 7, content: 'Hi' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ comments: [{ comment_id: 2 }] });
    expect(commentService.addComment).toHaveBeenCalledWith({ sessionId: '5', userId: 7, content: 'Hi' });
  });

  it('deletes a comment', async () => {
    vi.mocked(commentService.deleteComment).mockResolvedValue(undefined);

    const res = await request(app()).delete('/comments/5/3');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ msg: 'Comment Deleted Successfully' });
    expect(commentService.deleteComment).toHaveBeenCalledWith({ commentId: '3' });
  });

  it('maps validation and not-found errors with their original keys', async () => {
    vi.mocked(commentService.listComments).mockRejectedValueOnce(new ValidationError('Invalid tutor ID'));
    let res = await request(app()).get('/comments/abc');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid tutor ID' });

    vi.mocked(commentService.deleteComment).mockRejectedValueOnce(new NotFoundError('Comment not found'));
    res = await request(app()).delete('/comments/5/99');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ msg: 'Comment not found' });
  });

  it('returns 500 for unexpected errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(commentService.addComment).mockRejectedValue(new Error('boom'));

    const res = await request(app()).post('/comments/5').send({ content: 'Hi' });

    err.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Internal server error' });
  });
});
