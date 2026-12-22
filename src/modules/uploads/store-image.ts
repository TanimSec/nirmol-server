import { v2 as cloudinary } from "cloudinary";
import { env } from "../../config/env.js";
import { ApiError } from "../../lib/api-error.js";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

/** Saves the picture without its camera data, which can hold the customer's location. */
export async function storeImage(file: Buffer, type: string, folder: string) {
  try {
    const saved = await cloudinary.uploader.upload(`data:${type};base64,${file.toString("base64")}`, {
      folder: `nirmol/${folder}`,
      resource_type: "image",
      transformation: { width: 1600, height: 1600, crop: "limit", quality: "auto:good" },
      timeout: 25_000,
    });
    return saved.secure_url;
  } catch (error) {
    console.error("Cloudinary upload failed:", (error as { message?: string }).message);
    throw new ApiError(502, "The image could not be saved. Please try again.");
  }
}
