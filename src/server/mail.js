import handlebars from 'handlebars';
import { readFile } from 'node:fs/promises';
import { captureEmail } from './clients/mailtrap.js';

export function sendEmail(to, subject, text) {
  return captureEmail({ to, subject, text });
}

async function sendTemplate(template, data, to, subject, text) {
  const source = await readFile(new URL(`./emails/${template}.hbs`, import.meta.url), 'utf8');
  const html = handlebars.compile(source)(data);
  const logo = source.includes('cid:logo')
    ? await readFile(new URL('../../public/img/CAE.jpg', import.meta.url), 'base64')
    : undefined;
  return captureEmail({ to, subject, text, html, logo });
}

export function sendAnnouncementEmail(to, data) {
  const text = `Hello ${data.recipientName},\n\n${data.title}\n\n${data.body}${data.expiresAt ? `\n\nThis announcement expires on ${new Date(data.expiresAt).toLocaleString()}.` : ''}`;
  return sendTemplate('announcement', data, to, data.title, text);
}

export function sendSessionRequestEmail(to, data) {
  const text = `Hello ${data.tutorName}, you have a new session request from ${data.studentName} for ${data.courseName} on ${data.date} at ${data.time}.`;
  return sendTemplate('sessionRequest', data, to, 'New Session Request', text);
}

export function sendFeedbackEmail(to, data) {
  const text = `Hello ${data.studentName}, Thank you for attending the session. Please provide feedback.`;
  return sendTemplate('feedback', data, to, 'Provide Feedback to your Session!', text);
}

export function sendSessionReassignedToEmail(to, data) {
  const text = `Hello ${data.newTutorName}, a session for ${data.courseName} with ${data.studentName} on ${data.date} has been assigned to you.`;
  return sendTemplate('sessionReassignedTo', data, to, 'Session Assigned to You', text);
}

export function sendSessionReassignedFromEmail(to, data) {
  const text = `Hello ${data.oldTutorName}, your session for ${data.courseName} with ${data.studentName} on ${data.date} has been reassigned to ${data.newTutorName}.`;
  return sendTemplate('sessionReassignedFrom', data, to, 'Session Reassigned', text);
}

export function sendSessionCancelationEmail(to, data) {
  const text = `Hello ${data.studentName}, your session for ${data.courseName} on ${data.date} at ${data.time} has been canceled.`;
  return sendTemplate('cancelSession', data, to, 'Session Canceled', text);
}
