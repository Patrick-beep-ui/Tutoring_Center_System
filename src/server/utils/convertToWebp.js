import sharp from 'sharp';

/**
 * Resize an image buffer to 400x400 and convert to WebP
 * @param {Buffer} buffer - Original image buffer
 * @returns {Promise<Buffer>} - Processed WebP buffer
 */
export const convertToWebp = async (buffer) => {
  const image = sharp(buffer, { limitInputPixels: 25000000 });
  const { format, pages } = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(format) || pages > 1) throw new Error('Invalid image');
  return image.rotate()
    .resize(400, 400)
    .webp({ quality: 80 })
    .toBuffer();
};
