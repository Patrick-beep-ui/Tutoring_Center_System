// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as mail from '../mail.js';

const to = 'demo@example.com';
const data = {
  tutorName: 'Tutor', studentName: 'Student', courseName: 'Math', date: '2026-12-29',
  time: '09:00', oldTutorName: 'Max', newTutorName: 'Sam', recipientName: 'Jo',
  title: 'News', body: 'Hello', acceptUrl: 'https://example.com/accept',
};

beforeEach(() => {
  vi.stubEnv('MAILTRAP_API_TOKEN', 'test-only');
  vi.stubEnv('MAILTRAP_INBOX_ID', '123');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ success: true })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ['sendEmail', 'Demo', false],
  ['sendAnnouncementEmail', 'News', false],
  ['sendSessionRequestEmail', 'New Session Request', true],
  ['sendFeedbackEmail', 'Provide Feedback to your Session!', true],
  ['sendSessionReassignedToEmail', 'Session Assigned to You', true],
  ['sendSessionReassignedFromEmail', 'Session Reassigned', true],
  ['sendSessionCancelationEmail', 'Session Canceled', true],
])('%s uses only the sandbox', async (fn, subject, hasLogo) => {
  if (fn === 'sendEmail') await mail.sendEmail(to, subject, 'Hello');
  else await mail[fn](to, data);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://sandbox.api.mailtrap.io/api/send/123');
  expect(options.redirect).toBe('error');
  expect(options.headers.Authorization).toBe('Bearer test-only');
  const body = JSON.parse(options.body);
  expect(body).toMatchObject({ to: [{ email: to }], subject });
  expect(body.text).not.toContain('undefined');
  if (fn !== 'sendEmail') expect(body.html).toMatch(/<.+>/);
  if (fn === 'sendSessionRequestEmail') expect(body.html).toContain(data.acceptUrl);
  if (hasLogo) {
    expect(body.html).toContain('cid:logo');
    expect(body.attachments[0]).toMatchObject({
      content_id: 'logo', disposition: 'inline', content: expect.stringMatching(/^\/9j/),
    });
  } else expect(body.attachments).toBeUndefined();
});

it.each([
  ['MAILTRAP_INBOX_ID', undefined],
  ['MAILTRAP_INBOX_ID', '../send'],
  ['MAILTRAP_API_TOKEN', ''],
])('fails closed when %s is missing or invalid', async (name, value) => {
  vi.stubEnv(name, value);
  await expect(mail.sendEmail(to, 'Demo', 'Hello')).rejects.toThrow(/Mailtrap Sandbox/);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([Response.json({ success: false }), new Response('private', { status: 401 })])(
  'rejects unconfirmed captures without retry or fallback %#', async response => {
    fetch.mockResolvedValue(response);
    await expect(mail.sendEmail(to, 'Demo', 'Hello')).rejects.toThrow(/Mailtrap/);
    expect(fetch).toHaveBeenCalledTimes(1);
  }
);
