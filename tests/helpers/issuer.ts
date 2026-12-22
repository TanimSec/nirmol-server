import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";

const kid = randomUUID();
const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: "EdDSA", use: "sig" };

/** Stands in for the key endpoint that Better Auth serves from nirmol-client. */
const server = createServer((req, res) => {
  res.statusCode = req.url === "/api/auth/jwks" ? 200 : 404;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ keys: [jwk] }));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
server.unref();

export const issuerUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

interface TokenOptions {
  issuer?: string;
  audience?: string;
  expiresIn?: string;
  key?: CryptoKey;
  claims?: Record<string, unknown>;
}

export const signToken = (userId: string, options: TokenOptions = {}) =>
  new SignJWT(options.claims ?? {})
    .setProtectedHeader({ alg: "EdDSA", kid })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer(options.issuer ?? issuerUrl)
    .setAudience(options.audience ?? "nirmol-api")
    .setExpirationTime(options.expiresIn ?? "15m")
    .sign(options.key ?? pair.privateKey);
