https://learn-mcp-step-04.muhammadmustafa07.workers.dev/mcp


Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

## Reflection
- Learned: Better Auth gives MCP sign-in over OAuth. The org_id comes only from the access token and the role is read from D1 on every request.
- Hard part: deploy failed with ZodLazy is not a constructor, fixed with a zod/v4 alias in wrangler.toml. The sign-in also lost the OAuth query until I used the sig parameter and oauth2Continue before consent.
- Next: security review of the auth flow, then SSO (Prompt 9).
