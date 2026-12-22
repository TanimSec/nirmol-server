import type { Request, RequestHandler } from "express";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { isValidObjectId } from "mongoose";
import { env } from "../config/env.js";
import type { Role } from "../config/roles.js";
import { forbidden, unauthorized } from "../lib/api-error.js";
import { UserModel, type UserDoc } from "../modules/users/user.model.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: UserDoc;
  }
}

const keys = createRemoteJWKSet(new URL("/api/auth/jwks", env.CLIENT_URL));

async function readUserId(token: string) {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: env.CLIENT_URL,
      audience: env.JWT_AUDIENCE,
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "exp"],
    });
    return payload.sub;
  } catch (error) {
    // An unreachable key server is our fault, not a bad token.
    const badToken =
      error instanceof errors.JOSEError &&
      !(error instanceof errors.JWKSTimeout) &&
      error.code !== "ERR_JOSE_GENERIC";
    throw badToken ? unauthorized("Your session has expired. Please log in again.") : error;
  }
}

/** The role in the token is never trusted: the account is read again on every request. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
  if (scheme !== "Bearer" || !token) throw unauthorized();

  const id = await readUserId(token);
  const user = isValidObjectId(id) ? await UserModel.findById(id) : null;
  if (!user) throw unauthorized();
  if (user.status !== "ACTIVE") throw forbidden("Your account is deactivated. Contact support.");

  req.user = user;
  next();
};

/** Fails closed if a route forgot requireAuth. */
export function currentUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    const user = currentUser(req);
    if (!roles.includes(user.role)) throw forbidden();
    if (user.mustChangePassword) throw forbidden("Change your temporary password first.");
    next();
  };
