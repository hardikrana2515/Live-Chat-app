import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import path from 'path';

const hasCloudinaryConfig = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (hasCloudinaryConfig) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

/**
 * Uploads a local file to Cloudinary with automatic cleanup and fallback.
 * @param {string} localFilePath - Path to the file on local disk
 * @param {string} folder - Target folder in Cloudinary
 * @param {string} resourceType - 'auto', 'image', 'video', or 'raw'
 * @returns {Promise<string|null>} - Returns Cloudinary secure_url or null on failure
 */
export const uploadToCloudinary = async (localFilePath, folder = 'talkyy', resourceType = 'auto') => {
  if (!hasCloudinaryConfig || !localFilePath || !fs.existsSync(localFilePath)) return null;

  try {
    const isRaw = localFilePath.endsWith('.enc') || localFilePath.endsWith('.bin') || resourceType === 'raw';
    const filename = path.basename(localFilePath);
    const result = await cloudinary.uploader.upload(localFilePath, {
      folder: folder,
      resource_type: isRaw ? 'raw' : resourceType,
      public_id: filename,
      use_filename: true,
      unique_filename: false,
    });

    // Clean up local disk file after successful Cloudinary upload
    try {
      if (fs.existsSync(localFilePath)) {
        fs.unlinkSync(localFilePath);
      }
    } catch {
      // Ignore cleanup error
    }

    return result.secure_url;
  } catch (error) {
    console.error('[Cloudinary] Upload error:', error.message);
    // Return null so the calling controller can smoothly fall back to local disk storage
    return null;
  }
};

export default cloudinary;
