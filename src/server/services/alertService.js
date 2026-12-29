import connection from '../connection.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { NotFoundError, ValidationError } from './errors.js';

const UNACCEPTED_HOURS = Number(process.env.ALERT_UNACCEPTED_HOURS) || 24;
const CANCELLATION_RATE_PCT = Number(process.env.ALERT_CANCELLATION_PCT) || 20;
const ATTENDANCE_PCT = Number(process.env.ALERT_ATTENDANCE_PCT) || 60;
const ALERT_RECENCY_HOURS = Number(process.env.ALERT_RECENCY_HOURS) || 168;

async function resolveSemesterIdOrNotFound(requested, options = {}) {
  try {
    return await resolveSemesterId(requested, options);
  } catch (error) {
    if (error.message === 'No current semester is set') {
      throw new NotFoundError(error.message);
    }
    throw error;
  }
}

function validateDateRange(dateFrom, dateTo) {
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
  if ((dateFrom && !isDate(dateFrom)) || (dateTo && !isDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) {
    throw new ValidationError('Invalid date range');
  }
}

function insertIfNew({ semesterId, source = 'rule', transaction }) {
  return async ({ category, message, userId = null, status = 'unread' }) => {
    const [[existing]] = await connection.query(
      `SELECT alert_id FROM alerts
       WHERE category_id = (SELECT id FROM alerts_categories WHERE category_name = ?)
         AND (? IS NULL OR user_id = ?)
         AND (? IS NULL OR semester_id = ?)
         AND message = ?
       LIMIT 1`,
      { replacements: [category, userId, userId, semesterId, semesterId, message], transaction }
    );
    if (existing) return false;

    await connection.query(
      `INSERT INTO alerts (category_id, user_id, semester_id, source, message, status)
       SELECT id, ?, ?, ?, ?, ? FROM alerts_categories WHERE category_name = ?`,
      { replacements: [userId, semesterId, source, message, status, category], transaction }
    );
    return true;
  };
}

const mapAlertRow = (r) => ({
  alert_id: r.alert_id,
  category_id: r.category_id,
  category: r.category_name,
  severity_level: r.severity_level,
  description: r.description,
  user_id: r.user_id,
  user_name: r.user_first && r.user_last ? `${r.user_first} ${r.user_last}` : null,
  semester_id: r.semester_id,
  source: r.source,
  message: r.message,
  status: r.status,
  created_at: r.created_at,
});

export async function listAlerts({ semesterId, dateFrom, dateTo, status, limit }) {
  const resolvedSemesterId = await resolveSemesterIdOrNotFound(semesterId);
  validateDateRange(dateFrom, dateTo);
  const hasDateRange = Boolean(dateFrom || dateTo);
  const safeLimit = Math.min(Math.max(Number(limit) || (hasDateRange ? 50 : 10), 1), 50);

  const base = `
    SELECT a.alert_id, a.category_id,
           ac.category_name, ac.severity_level, ac.description,
           a.user_id, u.first_name AS user_first, u.last_name AS user_last,
           a.semester_id, a.source, a.message, a.status, a.created_at
    FROM alerts a
    JOIN alerts_categories ac ON ac.id = a.category_id
    LEFT JOIN users u ON u.user_id = a.user_id
    WHERE a.semester_id = :semester_id
  `;

  const run = async (recentOnly) => {
    let sql = base;
    const replacements = { semester_id: resolvedSemesterId, limit: safeLimit };
    if (status) {
      sql += ` AND a.status = :status`;
      replacements.status = status;
    }
    if (recentOnly) {
      sql += ` AND a.created_at >= (NOW() - INTERVAL :rc HOUR)`;
      replacements.rc = ALERT_RECENCY_HOURS;
    }
    if (dateFrom) {
      sql += ` AND a.created_at >= :date_from`;
      replacements.date_from = dateFrom;
    }
    if (dateTo) {
      sql += ` AND a.created_at < DATE_ADD(:date_to, INTERVAL 1 DAY)`;
      replacements.date_to = dateTo;
    }
    sql += ` ORDER BY a.created_at DESC, a.alert_id DESC LIMIT :limit`;
    const [rows] = await connection.query(sql, { replacements });
    return rows.map(mapAlertRow);
  };

  if (hasDateRange) {
    const alerts = await run(false);
    return { alerts, window: 'range' };
  }

  let alerts = await run(true);
  if (alerts.length > 0) {
    return { alerts, window: 'recent' };
  }

  alerts = await run(false);
  const noAlertsAtAll = alerts.length === 0;
  return { alerts, window: noAlertsAtAll ? 'recent' : 'fallback' };
}

export async function evaluateAlerts({ semesterId }) {
  return connection.transaction(async (transaction) => {
    const semester_id = await resolveSemesterIdOrNotFound(semesterId, { transaction });
    const emit = insertIfNew({ semesterId: semester_id, transaction });

    const generated = [];
    const count = async (category, n) => { if (n > 0) generated.push({ category, count: n }); };

    const [unaccepted] = await connection.query(`
      SELECT s.tutor_id, t.user_id AS tutor_user_id, s.student_id,
             c.course_name, s.session_id
      FROM session_details sd
      JOIN sessions s ON s.session_id = sd.session_id
      JOIN tutors t ON t.tutor_id = s.tutor_id
      JOIN courses c ON c.course_id = s.course_id
      WHERE sd.session_status = 'scheduled'
        AND s.semester_id = :semester_id
        AND sd.updatedAt < (NOW() - INTERVAL :hours HOUR)
    `, { replacements: { semester_id, hours: UNACCEPTED_HOURS }, transaction });
    let n1 = 0;
    for (const u of unaccepted) {
      const ok = await emit({
        category: 'unaccepted_session',
        message: `${u.course_name} session (id ${u.session_id}) still unaccepted for over ${UNACCEPTED_HOURS}h`,
        userId: u.tutor_user_id,
        status: 'unread',
      });
      if (ok) n1++;
    }
    await count('unaccepted_session', n1);

    const [cancels] = await connection.query(`
      SELECT m.major_name,
             COUNT(*) AS total,
             SUM(CASE WHEN sd.session_status = 'canceled' THEN 1 ELSE 0 END) AS canceled
      FROM sessions s
      JOIN session_details sd ON sd.session_id = s.session_id
      JOIN courses c ON c.course_id = s.course_id
      LEFT JOIN majors m ON m.major_id = c.major_id
      WHERE s.semester_id = :semester_id
      GROUP BY m.major_id, m.major_name
      HAVING total > 0 AND canceled / total * 100 > :rate
    `, { replacements: { semester_id, rate: CANCELLATION_RATE_PCT }, transaction });
    let n2 = 0;
    for (const cr of cancels) {
      const pct = Math.round((cr.canceled / cr.total) * 100);
      const ok = await emit({
        category: 'high_cancellation',
        message: `${cr.major_name || 'Unknown program'} has a ${pct}% cancellation rate`,
        userId: null,
      });
      if (ok) n2++;
    }
    await count('high_cancellation', n2);

    const [att] = await connection.query(`
      SELECT t.user_id AS tutor_user_id, u.first_name, u.last_name, s.tutor_id,
             COUNT(*) AS total,
             SUM(CASE WHEN sd.session_status = 'completed' THEN 1 ELSE 0 END) AS attended
      FROM sessions s
      JOIN session_details sd ON sd.session_id = s.session_id
      JOIN tutors t ON t.tutor_id = s.tutor_id
      JOIN users u ON u.user_id = t.user_id
      WHERE s.semester_id = :semester_id
        AND sd.session_status IN ('completed','scheduled','pending')
      GROUP BY s.tutor_id, t.user_id, u.first_name, u.last_name
      HAVING attended / total * 100 < :pct
    `, { replacements: { semester_id, pct: ATTENDANCE_PCT }, transaction });
    let n3 = 0;
    for (const a of att) {
      const pct = Math.round((a.attended / a.total) * 100);
      const ok = await emit({
        category: 'low_attendance',
        message: `${a.first_name} ${a.last_name} has ${pct}% attendance`,
        userId: a.tutor_user_id,
      });
      if (ok) n3++;
    }
    await count('low_attendance', n3);

    const [feedbacks] = await connection.query(`
      SELECT f.feedback_id, f.rating, s.tutor_id, t.user_id AS tutor_user_id,
             c.course_name, s.session_id
      FROM session_feedback f
      JOIN sessions s ON s.session_id = f.session_id
      JOIN tutors t ON t.tutor_id = s.tutor_id
      JOIN courses c ON c.course_id = s.course_id
      WHERE s.semester_id = :semester_id
        AND f.created_at >= (NOW() - INTERVAL 7 DAY)
    `, { replacements: { semester_id }, transaction });
    let n4 = 0;
    for (const f of feedbacks) {
      const ok = await emit({
        category: 'feedback_received',
        message: `New ${f.rating}/5 feedback on ${f.course_name} session (id ${f.session_id})`,
        userId: f.tutor_user_id,
      });
      if (ok) n4++;
    }
    await count('feedback_received', n4);

    const [[maxAnchor]] = await connection.query(`
      SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(message, '#', -1) AS UNSIGNED)), 0) AS anchor
      FROM alerts WHERE source = 'rule' AND category_id = (SELECT id FROM alerts_categories WHERE category_name = 'new_tutor_registered')
    `, { transaction });
    const [newTutors] = await connection.query(`
      SELECT user_id, first_name, last_name, ku_id FROM users
      WHERE role = 'tutor' AND user_id > :anchor
      ORDER BY user_id ASC
    `, { replacements: { anchor: maxAnchor.anchor }, transaction });
    let n5 = 0;
    for (const nt of newTutors) {
      const ok = await emit({
        category: 'new_tutor_registered',
        message: `New tutor registered: ${nt.first_name} ${nt.last_name} (#${nt.user_id})`,
        userId: null,
      });
      if (ok) n5++;
    }
    await count('new_tutor_registered', n5);

    const [events] = await connection.query(`
      SELECT sd.session_id, sd.session_status,
             s.tutor_id, t.user_id AS tutor_user_id,
             c.course_name, s.session_id as sid,
             u.first_name AS uf, u.last_name AS ul
      FROM session_details sd
      JOIN sessions s ON s.session_id = sd.session_id
      JOIN tutors t ON t.tutor_id = s.tutor_id
      JOIN courses c ON c.course_id = s.course_id
      LEFT JOIN users u ON u.user_id = t.user_id
      WHERE s.semester_id = :semester_id
        AND sd.session_status IN ('completed','scheduled','canceled')
        AND sd.createdAt >= (NOW() - INTERVAL 7 DAY)
    `, { replacements: { semester_id }, transaction });
    const evCounts = { completed: 0, scheduled: 0, canceled: 0 };
    for (const ev of events) {
      const map = {
        completed: ['session_completed', 'Session completed: '],
        scheduled: ['session_scheduled', 'Session scheduled: '],
        canceled: ['session_canceled', 'Session canceled: '],
      };
      const [cat, prefix] = map[ev.session_status];
      const ok = await emit({
        category: cat,
        message: `${prefix}${ev.course_name} (${ev.uf} ${ev.ul}, id ${ev.sid})`,
        userId: ev.tutor_user_id,
      });
      if (ok) evCounts[ev.session_status]++;
    }
    for (const k of Object.keys(evCounts)) {
      if (evCounts[k] > 0) await count(`session_${k}`, evCounts[k]);
    }

    const [coms] = await connection.query(`
      SELECT c.comment_id, c.content, s.semester_id, u.first_name AS uf, u.last_name AS ul
      FROM comments c
      JOIN sessions s ON s.session_id = c.session_id
      JOIN users u ON u.user_id = c.user_id
      WHERE s.semester_id = :semester_id
        AND c.created_at >= (NOW() - INTERVAL 7 DAY)
    `, { replacements: { semester_id }, transaction });
    let n7 = 0;
    for (const co of coms) {
      const ok = await emit({
        category: 'comment_added',
        message: `${co.uf} ${co.ul} commented: ${(co.content || '').slice(0, 40)}`,
        userId: null,
      });
      if (ok) n7++;
    }
    await count('comment_added', n7);

    const okWeekly = await emit({
      category: 'weekly_report_ready',
      message: 'Weekly performance report is available for review',
      userId: null,
    });
    if (okWeekly) await count('weekly_report_ready', 1);

    return { generated, semester_id };
  });
}

export async function markAlertRead({ alertId }) {
  return connection.transaction(async (transaction) => {
    const [result] = await connection.query(
      `UPDATE alerts SET status = 'read' WHERE alert_id = :id`,
      { replacements: { id: Number(alertId) }, transaction }
    );
    if (result.affectedRows === 0) {
      throw new NotFoundError('Alert not found');
    }
    return { message: 'Alert marked as read' };
  });
}
