import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import { organization } from "better-auth/plugins";
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { and, eq } from "drizzle-orm";
import * as schema from "./auth-schema.js";

export function mcpResource(env: Env): string {
  const baseURL = env.BETTER_AUTH_URL || "http://localhost:8787";
  return `${baseURL.replace(/\/+$/, "")}/mcp`;
}

async function strictFetchClientMetadataResource(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url =
    typeof input === "string"
      ? new URL(input)
      : input instanceof URL
        ? input
        : new URL(input.url);

  if (url.protocol !== "https:") {
    throw new Error("CIMD metadata URL must use https");
  }
  if (url.username || url.password) {
    throw new Error("CIMD metadata URL must not contain credentials");
  }
  const hostname = url.hostname.toLowerCase();
  const blockedHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);
  if (
    blockedHosts.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localhost")
  ) {
    throw new Error("CIMD metadata host is not allowed");
  }

  const ipV4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipV4) {
    const parts = ipV4.slice(1).map((n) => Number(n));
    const [a, b] = parts;
    if (parts.some((n) => n < 0 || n > 255)) throw new Error("Invalid IP address");
    const privateRange =
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224;
    if (privateRange) throw new Error("CIMD metadata IP is not allowed");
  }
  if (hostname.includes(":")) {
    const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      h === "::1" ||
      h === "::" ||
      h.startsWith("fe80:") ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("::ffff:127.") ||
      h.startsWith("::ffff:10.") ||
      h.startsWith("::ffff:192.168.") ||
      h.startsWith("::ffff:172.")
    ) {
      throw new Error("CIMD metadata IP is not allowed");
    }
  }

  const response = await fetch(url.toString(), {
    ...init,
    redirect: "manual",
  });

  // Refuse redirects; allow 304 to pass through.
  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    throw new Error(`CIMD metadata redirect refused (${response.status})`);
  }
  return response;
}

async function ensurePersonalOrg(db: ReturnType<typeof drizzle<typeof schema>>, userId: string, name?: string | null) {
  const existing = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1);
  if (existing.length > 0) return;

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
}

export function createAuth(env: Env) {
  const db = drizzle(env.DB, { schema });
  const baseURL = env.BETTER_AUTH_URL || "http://localhost:8787";

  return betterAuth({
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    disabledPaths: ["/token"],
    emailAndPassword: {
      enabled: true,
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            // Personal company created on first sign-in/sign-up.
            await ensurePersonalOrg(db, user.id, user.name);
          },
        },
      },
    },
    plugins: [
      jwt({
        disableSettingJwtHeader: true,
      }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource: mcpResource(env),
        scopes: ["openid", "profile", "email", "offline_access"],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: ["openid", "profile", "email", "offline_access"],
        postLogin: {
          page: "/consent",
          // Always go to consent page so the user can select a company.
          // On continuation (after setActive + continue), allow if active org is selected.
          shouldRedirect: async ({ session, isContinuation }) => {
            const active = (session as unknown as Record<string, unknown>).activeOrganizationId;
            if (isContinuation && typeof active === "string" && active.length > 0) {
              return false;
            }
            return true;
          },
          consentReferenceId: async ({ session, user }) => {
            const active = (session as unknown as Record<string, unknown>).activeOrganizationId;
            if (typeof active === "string" && active.length > 0) return active;
            // Fallback: ensure personal org exists and use it.
            await ensurePersonalOrg(db, user.id, user.name);
            const membership = await db
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(eq(schema.member.userId, user.id))
              .limit(1);
            return membership[0]?.organizationId;
          },
        },
        customAccessTokenClaims: async ({ referenceId }) => {
          // org_id is carried in the access token at issuance.
          if (!referenceId) return {};
          return { org_id: referenceId };
        },
      }),
      cimd({
        fetchClientMetadataResource: strictFetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
      organization(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

