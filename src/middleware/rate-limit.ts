import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const MINUTE = 60_000;

/**
 * shortcut: counts live in memory, so each Vercel instance counts on its own.
 * Use a shared store such as Redis if the limits must be exact.
 */
const limit = (max: number, minutes: number, message: string) =>
  rateLimit({
    windowMs: minutes * MINUTE,
    limit: max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // A signed-in user is counted by account, everyone else by address.
    keyGenerator: (req) => (req.user ? String(req.user._id) : ipKeyGenerator(req.ip ?? "")),
    message: { success: false, message },
  });

export const apiLimit = limit(600, 5, "Too many requests. Wait a few minutes and try again.");
export const uploadLimit = limit(40, 10, "Too many uploads. Wait a few minutes and try again.");
export const chatLimit = limit(20, 5, "You have sent many messages. Wait a few minutes and try again.");
