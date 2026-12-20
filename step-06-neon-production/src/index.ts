import { createMcpServer } from "./server.js";
import { createMcpHandler } from "agents/mcp/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createAuth, mcpResource } from "./auth.js";
import { html, signInPage, consentPage } from "./pages.js";
import * as schema from "./auth-schema.js";
import type { Identity, Role } from "./identity.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}


async function ensurePersonalOrg(db: ReturnType<typeof drizzle<typeof schema>>, userId: string, name?: string | null) {
  const existing = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1);
  if (existing.length > 0) return existing[0];

  const orgId = crypto.randomUUID();
  const now = new Date();
  const slugBase = (name || "personal")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "personal";
  const slug = `${slugBase}-${orgId.slice(0, 8)}`;
  await db.insert(schema.organization).values({
    id: orgId,
    name: `${name || "Personal"}'s Workspace`,
    slug,
    createdAt: now,
  });
  await db.insert(schema.member).values({
    id: crypto.randomUUID(),
    organizationId: orgId,
    userId,
    role: "owner",
    createdAt: now,
  });
  return { id: orgId };
}

async function getSessionFromRequest(auth: ReturnType<typeof createAuth>, request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  return session;
}

function getOrgIdFromClaims(claims: Record<string, unknown>): string | null {
  const orgId = claims.org_id;
  return typeof orgId === "string" && orgId.length > 0 ? orgId : null;
}

async function resolveIdentity(env: Env, claims: Record<string, unknown>): Promise<Identity | Response> {
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  const orgId = getOrgIdFromClaims(claims);

  if (!userId) {
    return json({ error: "invalid_token", error_description: "Missing subject in access token" }, 401);
  }
  if (!orgId) {
    return json({
      error: "invalid_token",
      error_description: "Missing org_id in access token. Reconnect and select a company on the consent screen.",
    }, 403);
  }

  // Role is looked up from membership table on EVERY /mcp request.
  const db = drizzle(env.DB, { schema });
  const rows = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.userId, userId)))
    .limit(1);

  const membership = rows[0];
  if (!membership) {
    return json({
      error: "insufficient_scope",
      error_description: "User is not a member of the selected company.",
    }, 403);
  }

  const role = (membership.role as Role) || "member";
  return { userId, orgId, role };
}

async function handleSignIn(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const error = url.searchParams.get("error") || undefined;
  const oauthQuery = url.searchParams.get("oauth_query") || (url.searchParams.has("sig") ? url.search.slice(1) : "");
  return html(signInPage(error, oauthQuery));
}

async function handleConsentPage(request: Request, env: Env): Promise<Response> {
  const auth = createAuth(env);
  const url = new URL(request.url);
  const oauthQuery = url.searchParams.get("oauth_query") || (url.searchParams.has("sig") ? url.search.slice(1) : "");
  if (!oauthQuery) {
    return html(signInPage("Missing OAuth query. Start sign-in from your MCP client."), 400);
  }

  const session = await getSessionFromRequest(auth, request);
  if (!session?.user) {
    const signInUrl = new URL("/sign-in", url.origin);
    signInUrl.searchParams.set("oauth_query", oauthQuery);
    return Response.redirect(signInUrl.toString(), 302);
  }

  const db = drizzle(env.DB, { schema });
  await ensurePersonalOrg(db, session.user.id, session.user.name);

  const orgRows = await db
    .select({
      id: schema.organization.id,
      name: schema.organization.name,
      role: schema.member.role,
    })
    .from(schema.member)
    .innerJoin(schema.organization, eq(schema.member.organizationId, schema.organization.id))
    .where(eq(schema.member.userId, session.user.id));

  // Parse minimal client/scope info from oauth_query (signed by Better Auth; we only display it).
  const queryParams = new URLSearchParams(oauthQuery);
  const clientId = queryParams.get("client_id") || "";
  const scope = (queryParams.get("scope") || "").split(/\s+/).filter(Boolean);
  const redirectUri = queryParams.get("redirect_uri") || undefined;

  // Try to resolve display name from public client endpoint if available.
  let clientName = clientId;
  try {
    const publicClient = await (auth.api as any).getOAuthClientPublic?.({
      query: { client_id: clientId },
      headers: request.headers,
    });
    if (publicClient?.client_name) clientName = publicClient.client_name;
    else if (publicClient?.name) clientName = publicClient.name;
  } catch {
    // ignore - display client id
  }

  const activeOrg = (session.session as unknown as Record<string, unknown>).activeOrganizationId;
  const selectedOrgId = typeof activeOrg === "string" ? activeOrg : orgRows[0]?.id;

  return html(
    consentPage({
      oauthQuery,
      clientName,
      clientId,
      scopes: scope,
      redirectUri,
      orgs: orgRows.map((o) => ({ id: o.id, name: o.name, role: o.role })),
      selectedOrgId,
    }),
  );
}

async function handleConsentSelect(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const auth = createAuth(env);
  const session = await getSessionFromRequest(auth, request);
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const form = await request.formData();
  const oauthQuery = String(form.get("oauth_query") || "");
  const orgId = String(form.get("org_id") || "");
  const decision = String(form.get("decision") || "deny");

  if (!oauthQuery) return html(signInPage("Missing OAuth query."), 400);
  if (decision !== "allow") {
    // Deny: call consent endpoint with accept=false.
    const denyRes = await (auth.api as any).oauth2Consent({
      body: { accept: false, oauth_query: oauthQuery },
      headers: request.headers,
      asResponse: true,
    });
    if (denyRes instanceof Response) return denyRes;
    const denyData = denyRes as { redirect?: boolean; url?: string; uri?: string };
    const to = denyData.url || denyData.uri;
    if (to) return Response.redirect(to, 302);
    return json(denyData);
  }

  if (!orgId) {
    return html(signInPage("Select a company before allowing access."), 400);
  }

  const db = drizzle(env.DB, { schema });
  // Ensure the signed-in user is a member of the selected org (tenant isolation).
  const membership = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.userId, session.user.id)))
    .limit(1);
  if (membership.length === 0) {
    return new Response("Forbidden: not a member of selected company", { status: 403 });
  }

  // Set active organization on the session BEFORE issuing consent/continuing.
  // This is only for issuance (consentReferenceId reads session.activeOrganizationId).
  // /mcp will NEVER read session active org; it reads org_id from the verified token claim.
  try {
    await (auth.api as any).setActiveOrganization({
      body: { organizationId: orgId },
      headers: request.headers,
    });
  } catch {
    // Fallback: update session row directly for this session.
    await db
      .update(schema.session)
      .set({ activeOrganizationId: orgId })
      .where(eq(schema.session.id, session.session.id));
  }

  // Continue/accept consent. oauth2.consent is the endpoint that issues redirect with code.
const readRedirect = async (res: unknown): Promise<string | null> => {
    const data = (res instanceof Response ? await res.json().catch(() => ({})) : res) as {
      url?: string;
      uri?: string;
      redirectTo?: string;
    };
    return data.url || data.uri || data.redirectTo || null;
  };

  // Step 1: resume after the company-selection (post-login) step.
  const continueRes = await (auth.api as any).oauth2Continue({
    body: { postLogin: true, oauth_query: oauthQuery },
    headers: request.headers,
    asResponse: true,
  });
  let next = await readRedirect(continueRes);

  // Step 2: if Better Auth now asks for consent, accept it.
  if (next && next.startsWith("/consent")) {
    const consentRes = await (auth.api as any).oauth2Consent({
      body: { accept: true, oauth_query: next.split("?")[1] || "" },
      headers: request.headers,
      asResponse: true,
    });
    next = await readRedirect(consentRes);
  }

  if (next) return Response.redirect(new URL(next, request.url).toString(), 302);
  return json({ error: "no_redirect" }, 500);
}

async function handleSetupPersonalOrg(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const auth = createAuth(env);
  const session = await getSessionFromRequest(auth, request);
  if (!session?.user) return json({ error: "unauthorized" }, 401);
  const db = drizzle(env.DB, { schema });
  await ensurePersonalOrg(db, session.user.id, session.user.name);
  return json({ ok: true });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const auth = createAuth(env);

    if (url.pathname === "/sign-in") {
      return handleSignIn(request);
    }
    if (url.pathname === "/consent") {
      return handleConsentPage(request, env);
    }
    if (url.pathname === "/api/consent/select") {
      return handleConsentSelect(request, env);
    }
    if (url.pathname === "/api/setup-personal-org") {
      return handleSetupPersonalOrg(request, env);
    }

    if (url.pathname === "/mcp") {
      const protectedHandler = requireMcpAuth(auth, async (req, accessTokenClaims) => {
        const identityOrError = await resolveIdentity(env, accessTokenClaims as Record<string, unknown>);
        if (identityOrError instanceof Response) return identityOrError;

        // Per-request MCP handler/server, no module-global identity.
        // `legacy: "reject"` keeps the endpoint on the 2026-07-28 protocol only
        // (no 2025-era sessionful fallback), as the MCP plugin README requires.
        const handler = createMcpHandler(() => createMcpServer(env, identityOrError), {
          legacy: "reject",
        });
        return handler(req, env, ctx);
      }, { resource: mcpResource(env) });

      return protectedHandler(request);
    }

    // Let Better Auth handle OAuth discovery, /api/auth/*, token, register, etc.
    const authResponse = await auth.handler(request);
    if (authResponse) return authResponse;

    return new Response("Not Found", { status: 404 });
  },
};
