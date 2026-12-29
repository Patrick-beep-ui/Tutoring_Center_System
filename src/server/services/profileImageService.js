import { convertToWebp } from '../utils/convertToWebp.js';

export function createProfileImageService({ findUser, storage }) {
  async function resolveKey(actor, id, editing) {
    if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) return { error: 'missing' };
    const canEdit = String(actor.user_id) === String(id) || ['admin', 'dev'].includes(actor.role);
    if (editing && !canEdit) return { error: 'forbidden' };
    const user = await findUser(id);
    if (!user) return { error: 'missing' };
    if (!canEdit && user.role !== 'tutor') return { error: 'forbidden' };
    // Only the database supplies the storage prefix and filename. Preserve leading zeroes.
    const kuId = String(user.ku_id ?? '').trim();
    if (!['student', 'tutor', 'admin', 'dev'].includes(user.role) ||
        !/^[A-Za-z0-9_-]{1,255}$/.test(kuId)) return { error: 'identity' };
    return { key: `profile/${user.role}/${kuId}.webp` };
  }

  return {
    async save(actor, id, buffer) {
      const target = await resolveKey(actor, id, true);
      if (target.error) return target;
      if (!buffer?.length) return { error: 'invalid' };
      let image;
      try {
        image = await convertToWebp(buffer);
      } catch {
        return { error: 'invalid' };
      }
      await storage().put(target.key, image);
      return { image };
    },
    async read(actor, id) {
      const target = await resolveKey(actor, id, false);
      if (target.error) return target;
      const image = await storage().get(target.key);
      return image ? { image } : { error: 'missing' };
    },
  };
}
