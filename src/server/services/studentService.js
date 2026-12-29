import connection from '../connection.js';
import { resolveSemesterId } from '../utils/currentSemester.js';
import { NotFoundError } from './errors.js';

const STUDENTS_QUERY = `SELECT
                CONCAT(u.first_name, ' ', u.last_name) AS student_name,
                u.email AS student_email,
                u.ku_id AS student_id,
                m.major_name AS student_major,
                GROUP_CONCAT(DISTINCT c.course_code ORDER BY c.course_code SEPARATOR ', ') AS user_courses,
                GROUP_CONCAT(DISTINCT c.course_name ORDER BY c.course_name SEPARATOR ', ') AS student_courses_names,
                u.user_id AS id
            FROM
                users u
            JOIN
                majors m ON u.major_id = m.major_id
            JOIN
                user_courses tc ON u.user_id = tc.user_id AND tc.status = 'Received' AND tc.semester_id = :semester_id
            LEFT JOIN
                courses c ON c.course_id = tc.course_id
            WHERE
                u.role = 'student'
            GROUP BY
                student_name, student_email, student_id, student_major, id
            ORDER BY
                student_id;`;

export async function listStudents({ semesterId }) {
  let resolvedSemesterId;
  try {
    resolvedSemesterId = await resolveSemesterId(semesterId);
  } catch (error) {
    if (error.message === 'No current semester is set') {
      throw new NotFoundError(error.message);
    }
    throw error;
  }

  return connection.query(STUDENTS_QUERY, {
    replacements: { semester_id: resolvedSemesterId },
    type: connection.QueryTypes.SELECT,
  });
}
