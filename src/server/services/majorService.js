import Major from '../models/Major.js';
import connection from '../connection.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

function asUniqueConflict(error, message) {
  if (error.name === 'SequelizeUniqueConstraintError') {
    throw new ConflictError(message);
  }
  throw error;
}

export async function listMajors() {
  return Major.findAll();
}

export async function createMajor({ majorName }) {
  return connection.transaction(async (transaction) => {
    try {
      const major = await Major.create({ major_name: majorName }, { transaction });
      return major;
    } catch (error) {
      asUniqueConflict(error, 'This major already exists');
    }
  });
}

export async function updateMajor({ majorId, majorName }) {
  if (!majorName || !majorName.trim()) {
    throw new ValidationError('Major name is required');
  }

  return connection.transaction(async (transaction) => {
    const major = await Major.findByPk(majorId, { transaction });
    if (!major) throw new NotFoundError('Major not found');
    major.major_name = majorName.trim();
    try {
      await major.save({ transaction });
    } catch (error) {
      asUniqueConflict(error, 'A major with that name already exists');
    }
    return major;
  });
}

export async function deleteMajor({ majorId }) {
  return connection.transaction(async (transaction) => {
    const major = await Major.findByPk(majorId, { transaction });
    if (!major) throw new NotFoundError('Major not found');
    await major.destroy({ transaction });
  });
}
