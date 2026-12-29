import {
  listAnnouncements,
  createAnnouncement as createAnnouncementRecord,
  updateAnnouncement as updateAnnouncementRecord,
  deleteAnnouncement as deleteAnnouncementRecord,
} from '../services/announcementService.js';
import { sendServiceError } from './serviceErrorHandler.js';

export async function getAnnouncements(req, res) {
  try {
    const announcements = await listAnnouncements({
      role: req.user?.role,
      semesterId: req.query.semester_id,
      includeExpired: req.query.include_expired,
    });
    return res.json({ announcements });
  } catch (error) {
    return sendServiceError(res, error);
  }
}

export async function createAnnouncement(req, res) {
  try {
    const announcement = await createAnnouncementRecord({
      data: req.body || {},
      authorId: req.user.user_id,
    });
    return res.status(201).json({ announcement });
  } catch (error) {
    return sendServiceError(res, error);
  }
}

export async function updateAnnouncement(req, res) {
  try {
    const announcement = await updateAnnouncementRecord({
      announcementId: req.params.announcement_id,
      data: req.body || {},
    });
    return res.json({ announcement });
  } catch (error) {
    return sendServiceError(res, error);
  }
}

export async function deleteAnnouncement(req, res) {
  try {
    await deleteAnnouncementRecord({ announcementId: req.params.announcement_id });
    return res.status(204).send();
  } catch (error) {
    return sendServiceError(res, error);
  }
}
