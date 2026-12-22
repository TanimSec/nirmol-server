import { Router } from "express";
import multer from "multer";
import { ROLES, type Role } from "../../config/roles.js";
import { badRequest, forbidden, notFound } from "../../lib/api-error.js";
import { sendData } from "../../lib/respond.js";
import { currentUser, requireAuth } from "../../middleware/auth.js";
import { uploadLimit } from "../../middleware/rate-limit.js";
import { imageType } from "./image-type.js";
import { storeImage } from "./store-image.js";

/** What a picture is for, and who may upload it. */
const PURPOSES = new Map<string, readonly Role[]>([
  ["category", ["ADMIN"]],
  ["waste", ["CUSTOMER"]],
  ["proof", ["OPERATOR"]],
  ["profile", ROLES],
]);

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
}).single("image");

export const uploadRoutes = Router();

uploadRoutes.post(
  "/:purpose",
  requireAuth,
  uploadLimit,
  // Checked before the file is read into memory.
  (req, _res, next) => {
    const allowed = PURPOSES.get(String(req.params.purpose));
    if (!allowed) throw notFound("Upload type");
    if (!allowed.includes(currentUser(req).role)) throw forbidden();
    next();
  },
  receive,
  async (req, res) => {
    if (!req.file) throw badRequest("Choose an image");
    const type = imageType(req.file.buffer);
    if (!type) throw badRequest("Use a JPG, PNG or WebP image");
    const url = await storeImage(req.file.buffer, type, String(req.params.purpose));
    sendData(res, { url }, "Image uploaded", 201);
  },
);
