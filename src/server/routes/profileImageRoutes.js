import { Router } from 'express';
import passport from 'passport';
import User from '../models/User.js';
import { receiveProfileImage } from '../middlewares/uploadMiddleware.js';
import { createProfileStorage } from '../clients/profileStorage.js';
import { createProfileImageService } from '../services/profileImageService.js';
import { createProfileImageController } from '../controllers/profileImageController.js';

let storage;
const controller = createProfileImageController(createProfileImageService({
  findUser: id => User.findByPk(id, { attributes: ['user_id', 'role', 'ku_id'] }),
  storage: () => storage ??= createProfileStorage(),
}));

const router = Router();
const authenticated = passport.authenticate('jwt', { session: false });
router.get('/profile-images/:user_id', authenticated, controller.read);
router.post('/profile-images/:user_id', authenticated, receiveProfileImage, controller.save);
// Older tabs still use the original URL. Never trust the role supplied in it.
router.post('/uploadProfilePic/:role/:user_id', authenticated, receiveProfileImage, controller.save);
export default router;
