import { timingSafeEqual } from "./ids";

export type AdminEnv = {
  ADMIN_AUTH_MODE?: string;
  ADMIN_TOKEN?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
};

type Jwk = { kid: string; kty: string; n: string; e: string; alg?: string };

function b64urlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function decodeJson(part: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part))) as Record<string, unknown>;
}

async function verifyAccessJwt(token: string, teamDomain: string, audience: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (header.alg !== "RS256") return false;
  const issuer = teamDomain.replace(/\/$/, "");
  if (payload.iss !== issuer) return false;
  const aud = payload.aud;
  const audOk = Array.isArray(aud) ? aud.includes(audience) : aud === audience;
  if (!audOk) return false;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === "number" && payload.exp < now) return false;
  if (typeof payload.nbf === "number" && payload.nbf > now) return false;

  const certsUrl = `${issuer}/cdn-cgi/access/certs`;
  const certsResponse = await fetch(certsUrl);
  if (!certsResponse.ok) return false;
  const certs = (await certsResponse.json()) as { keys?: Jwk[] };
  const kid = typeof header.kid === "string" ? header.kid : "";
  const jwk = (certs.keys ?? []).find((key) => key.kid === kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), data);
}

export async function authorizeAdmin(request: Request, env: AdminEnv): Promise<boolean> {
  const mode = (env.ADMIN_AUTH_MODE || "token").toLowerCase();
  const headerToken =
    request.headers.get("X-Admin-Token") ||
    request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  const tokenOk = Boolean(env.ADMIN_TOKEN) && timingSafeEqual(headerToken, env.ADMIN_TOKEN ?? "");

  if (mode === "token") return tokenOk;
  if (mode === "access") {
    const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!jwt || !env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return false;
    return verifyAccessJwt(jwt, env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD);
  }
  if (mode === "both") {
    if (tokenOk) return true;
    const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!jwt || !env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return false;
    return verifyAccessJwt(jwt, env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD);
  }
  return tokenOk;
}
