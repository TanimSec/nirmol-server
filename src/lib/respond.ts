import type { Response } from "express";

export function sendData(res: Response, data: unknown, message?: string, status = 200) {
  res.status(status).json({ success: true, message, data });
}
