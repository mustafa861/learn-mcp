https://learn-mcp-step-04.muhammadmustafa07.workers.dev/mcp


Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

Security review: aud/iss/expiry are verified by Better Auth (requireMcpAuth, jose jwtVerify). Redirect URI is validated at /authorize, the consent POST never reads redirect_uri or client_id. CIMD fetcher refuses 301/302/303/307/308 and allows 304. Known tradeoff: Dynamic Client Registration stays on as the spec's fallback. CORS is not set explicitly (to do later).

## Reflection
- Learned: Better Auth gives MCP sign-in over OAuth. The org_id comes only from the access token and the role is read from D1 on every request.
- Hard part: deploy failed with ZodLazy is not a constructor, fixed with a zod/v4 alias in wrangler.toml. The sign-in also lost the OAuth query until I used the sig parameter and oauth2Continue before consent.
- Next: I will learn how to give each company its own database rows (step 5). SSO is skipped for now.
