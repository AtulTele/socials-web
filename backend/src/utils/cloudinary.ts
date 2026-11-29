
import { v2 as cloudinary } from "cloudinary";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config({
  path: "./.env",
});

// Cloudinary configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Safely remove temporary uploaded files
const cleanupTempFile = (localFilePath: string) => {
  try {
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
  } catch (error) {
    console.error("Temporary file cleanup failed:", error);
  }
};

// Upload image or other supported media
export const uploadToCloudinary = async (localFilePath: string) => {
  try {
    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: "auto",
    });

    if (!response.secure_url || !response.public_id) {
      throw new Error("Invalid Cloudinary upload response");
    }

    console.log("Cloudinary upload successful:", response.public_id);

    return response;
  } catch (error) {
    console.error("Cloudinary Upload Error:", error);
    throw error;
  } finally {
    cleanupTempFile(localFilePath);
  }
};

// Upload video
export const uploadVideoToCloudinary = async (
  localFilePath: string
) => {
  try {
    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: "video",
    });

    if (!response.secure_url || !response.public_id) {
      throw new Error("Invalid Cloudinary video upload response");
    }

    console.log("Cloudinary video upload successful:", response.public_id);

    return response;
  } catch (error) {
    console.error("Cloudinary Video Upload Error:", error);
    throw error;
  } finally {
    cleanupTempFile(localFilePath);
  }
};

// Delete image or video from Cloudinary
export const removeFromCloudinary = async (
  publicId: string,
  resourceType: "image" | "video"
) => {
  try {
    const response = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
    });

    console.log("Cloudinary deletion result:", response);

    return response;
  } catch (error) {
    console.error("Cloudinary Delete Error:", error);
    throw error;
  }
};
