import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { MulterError } from "multer";
import { ZodError } from "zod";
import { ApiError } from "../lib/api-error.js";

export const routeNotFound: RequestHandler = (req, res) => {
  res.status(404).json({ success: false, message: `No route for ${req.method} ${req.path}` });
};

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const details = Object.fromEntries(
      error.issues.map((issue) => [issue.path.join("."), issue.message]),
    );
    return new ApiError(400, "Please check the highlighted fields", details);
  }
  if (error instanceof mongoose.Error.CastError) return new ApiError(400, "That ID is not valid");
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    const isEmail = "email" in ((error as { keyPattern?: object }).keyPattern ?? {});
    return new ApiError(
      409,
      isEmail ? "An account with this email already exists" : "That name is already in use",
    );
  }
  if (error instanceof MulterError) {
    return error.code === "LIMIT_FILE_SIZE"
      ? new ApiError(413, "Use an image smaller than 3 MB")
      : new ApiError(400, "Send one image file");
  }
  if (error instanceof SyntaxError && "body" in error) {
    return new ApiError(400, "The request body is not valid JSON");
  }
  return null;
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const known = toApiError(error);
  if (!known) console.error(error);
  res.status(known?.status ?? 500).json({
    success: false,
    message: known?.message ?? "Something went wrong on our side. Please try again.",
    details: known?.details,
  });
};
