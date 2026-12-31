import type { Token } from "./types.ts";
import { load, save } from "../config/store.ts";
export const issuer = "https://auth-api.8slp.net";
export const resource = "https://public-api.8slp.net/mcp";
export const redirect_uri = "http://127.0.0.1:49382/callback";
export const scope = "read_device write_device";
export class ReconnectRequired extends Error {}
async function request<T>(
  url: string,
  body?: Record<string, string | string[]>,
  json = false,
): Promise<T> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: body
      ? {
          "Content-Type": json
            ? "application/json"
            : "application/x-www-form-urlencoded",
        }
      : {},
    body: body
      ? json
        ? JSON.stringify(body)
        : new URLSearchParams(body as Record<string, string>)
      : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (
    [400, 401].includes(response.status) &&
    data.error === "invalid_grant" &&
    body?.grant_type === "refresh_token"
  )
    throw new ReconnectRequired("invalid_grant");
  if (!response.ok)
    throw Error(
      "OAuth HTTP " +
        response.status +
        " " +
        String(data.error || "")
          .replace(/[^a-z_]/g, "")
          .slice(0, 50),
    );
  return data;
}
export async function client() {
  const existing = await load<{ client_id: string }>("client");
  if (existing) return existing;
  const metadata = await request<{
    resource: string;
    authorization_servers: string[];
  }>("https://public-api.8slp.net/.well-known/oauth-protected-resource/mcp");
  if (
    metadata.resource !== resource ||
    !metadata.authorization_servers?.includes(issuer)
  )
    throw Error("Unexpected OAuth resource");
  const server = await request<Record<string, string>>(
    issuer + "/.well-known/oauth-authorization-server",
  );
  if (
    server.issuer !== issuer ||
    server.registration_endpoint !== issuer + "/v1/oauth/register" ||
    server.token_endpoint !== issuer + "/v1/tokens" ||
    server.authorization_endpoint !== issuer + "/v1/ui/authorize"
  )
    throw Error("Check OAuth metadata");
  const data = await request<{
    client_id: string;
    redirect_uris: string[];
    client_secret?: string;
  }>(
    server.registration_endpoint,
    {
      client_name: "Eight Sleep for Google Home",
      redirect_uris: [redirect_uri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope,
    },
    true,
  );
  if (
    !data.client_id ||
    !data.redirect_uris?.includes(redirect_uri) ||
    data.client_secret
  )
    throw Error("Unexpected registration response");
  await save("client", { client_id: data.client_id });
  return { client_id: data.client_id };
}
export function accountId(token: Partial<Token>) {
  const id = token?.user_id ?? token?.userId;
  if (
    typeof id !== "string" ||
    !id.trim() ||
    (token.userId !== undefined && token.userId !== id) ||
    (token.user_id !== undefined && token.user_id !== id)
  )
    throw Error("Missing or inconsistent Eight Sleep identity");
  return id;
}
export async function exchange(
  profile: string,
  params: Record<string, string>,
  previous: Partial<Token> = {},
) {
  const data = await request<Token & { expires_in: number }>(
    issuer + "/v1/tokens",
    {
      ...(await client()),
      resource,
      ...params,
    },
  );
  if (
    !data.access_token ||
    !Number.isFinite(Number(data.expires_in)) ||
    Number(data.expires_in) <= 0
  )
    throw Error("Invalid OAuth response");
  const record = {
    ...previous,
    ...data,
    expires: Date.now() + Number(data.expires_in) * 1000,
  };
  const id = accountId(record);
  if (previous.access_token && accountId(previous) !== id)
    throw Error("Eight Sleep account changed during refresh");
  await save(profile, record);
  return record;
}
const pending = new Map<string, Promise<string>>();
export async function access(profile: string, refresh = false) {
  if (pending.has(profile)) return pending.get(profile)!;
  const op = (async () => {
    let token = await load<Token>(profile);
    if (!token) throw Error("Sign in first");
    if (
      typeof token.access_token !== "string" ||
      !token.access_token ||
      !Number.isFinite(token.expires) ||
      (token.refresh_token != null && typeof token.refresh_token !== "string")
    )
      throw Error("Invalid stored credential");
    if (refresh || token.expires < Date.now() + 60000) {
      if (!token.refresh_token)
        throw new ReconnectRequired("Reconnect required");
      token = await exchange(
        profile,
        { grant_type: "refresh_token", refresh_token: token.refresh_token },
        token,
      );
    }
    return token.access_token;
  })();
  pending.set(profile, op);
  try {
    return await op;
  } finally {
    pending.delete(profile);
  }
}
