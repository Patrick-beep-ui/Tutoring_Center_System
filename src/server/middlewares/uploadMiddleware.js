import multer from 'multer';

const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
}).single('profilePic');

export function receiveProfileImage(req, res, next) {
  receive(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'Maximum image size is 5 MB.' });
    return res.status(400).json({ message: 'Invalid image upload.' });
  });
}
