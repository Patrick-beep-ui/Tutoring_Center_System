const errors = {
  identity: [422, 'Account needs a valid role and KU ID.'],
  missing: [404, 'Picture or account not found.'],
  forbidden: [403, 'Access denied.'],
  invalid: [400, 'Select a valid JPEG, PNG or WebP image.'],
};

export function createProfileImageController(service) {
  const handle = (editing) => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const result = editing
        ? await service.save(req.user, req.params.user_id, req.file?.buffer)
        : await service.read(req.user, req.params.user_id);
      if (result.error) {
        const [status, message] = errors[result.error];
        return res.status(status).json({ message });
      }
      if (editing) return res.json({ message: 'Profile picture uploaded successfully' });
      return res.type('image/webp').send(result.image);
    } catch (error) {
      console.error('Profile image operation failed:', error.name, error.$metadata?.httpStatusCode);
      return res.status(503).json({ message: 'Profile image storage unavailable.' });
    }
  };
  return { save: handle(true), read: handle(false) };
}
