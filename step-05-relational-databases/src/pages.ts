export function html(content: string, status = 200): Response {
  return new Response(content, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function signInPage(error?: string, oauthQuery?: string): string {
  const msg = error ? `<p class="err">${escapeHtml(error)}</p>` : "";
  const oauthParam = oauthQuery ? `?oauth_query=${encodeURIComponent(oauthQuery)}` : "";
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Sign in - Stockroom MCP</title>
<style>body{font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;line-height:1.4}
label{display:block;margin-top:12px}input{width:100%;padding:8px;margin-top:4px;box-sizing:border-box}
button{margin-top:16px;padding:10px 14px;width:100%} .err{color:#b00020} .card{border:1px solid #ddd;padding:16px;border-radius:8px}
small{color:#555}</style></head><body>
<h1>Stockroom MCP</h1>
<div class="card">
<h2>Sign in</h2>
${msg}
<form id="signin-form">
<label>Email<input name="email" type="email" required /></label>
<label>Password<input name="password" type="password" required minlength="8" /></label>
<button type="submit">Sign in</button>
</form>
<p><small>No account? <a href="${oauthParam}" id="toggle">Create one</a></small></p>
</div>
<script>
const params = new URLSearchParams(location.search);
const oauthQuery = params.get('oauth_query') || (params.has('sig') ? location.search.slice(1) : '');
const form = document.getElementById('signin-form');
const toggle = document.getElementById('toggle');
let mode = 'signin';
toggle.addEventListener('click', (e) => {
  e.preventDefault();
  mode = mode === 'signin' ? 'signup' : 'signin';
  form.querySelector('button').textContent = mode === 'signin' ? 'Sign in' : 'Create account';
  toggle.textContent = mode === 'signin' ? 'Create one' : 'Sign in instead';
  document.querySelector('h2').textContent = mode === 'signin' ? 'Sign in' : 'Create account';
  const href = oauthQuery ? '?oauth_query=' + encodeURIComponent(oauthQuery) : '';
  toggle.setAttribute('href', href);
});
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const body = { email: fd.get('email'), password: fd.get('password') };
  const endpoint = mode === 'signin' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email';
  if (mode === 'signup') body.name = body.email.split('@')[0] || 'User';
  const url = new URL(endpoint, location.origin);
  if (oauthQuery) url.searchParams.set('oauth_query', oauthQuery);
  const res = await fetch(url, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body), credentials:'include' });
  const data = await res.json().catch(()=> ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error?.message || data?.error || 'Sign in failed';
    location.search = '?error=' + encodeURIComponent(msg) + (oauthQuery ? '&oauth_query=' + encodeURIComponent(oauthQuery) : '');
    return;
  }
  // After sign-in, ensure personal org exists, then continue OAuth flow.
  await fetch('/api/setup-personal-org', { method:'POST', credentials:'include' }).catch(()=>{});
  const cont = await fetch('/api/auth/oauth2/continue?oauth_query=' + encodeURIComponent(oauthQuery), {
    method:'POST', headers:{'content-type':'application/json'}, credentials:'include',
    body: JSON.stringify({ oauth_query: oauthQuery })
  });
  const contData = await cont.json().catch(()=> ({}));
  if (contData && contData.redirect && contData.url) { location.href = contData.url; return; }
  if (contData && contData.url) { location.href = contData.url; return; }
  // fallback
  location.href = '/consent?' + (oauthQuery ? 'oauth_query=' + encodeURIComponent(oauthQuery) : '');
});
</script></body></html>`;
}

export function consentPage(opts: {
  oauthQuery: string;
  clientName: string;
  clientId: string;
  scopes: string[];
  redirectUri?: string;
  orgs: Array<{ id: string; name: string; role: string }>;
  selectedOrgId?: string;
  error?: string;
}): string {
  const msg = opts.error ? `<p class="err">${escapeHtml(opts.error)}</p>` : "";
  const orgOptions = opts.orgs
    .map((o) => {
      const sel = o.id === opts.selectedOrgId ? " selected" : "";
      return `<option value="${escapeHtml(o.id)}"${sel}>${escapeHtml(o.name)} (${escapeHtml(o.role)})</option>`;
    })
    .join("");
  const scopes = opts.scopes.map((s) => `<li>${escapeHtml(s)}</li>`).join("") || "<li>(none)</li>";
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Authorize - Stockroom MCP</title>
<style>body{font-family:system-ui,sans-serif;max-width:520px;margin:40px auto;padding:0 16px;line-height:1.4}
button{margin-top:12px;padding:10px 14px;margin-right:8px} .err{color:#b00020} .card{border:1px solid #ddd;padding:16px;border-radius:8px}
select{width:100%;padding:8px;margin-top:4px} .muted{color:#555;font-size:14px;word-break:break-word}</style></head><body>
<h1>Authorize access</h1>
<div class="card">
${msg}
<p><strong>${escapeHtml(opts.clientName || "MCP client")}</strong> wants access to your Stockroom MCP server.</p>
<p class="muted">Client ID: ${escapeHtml(opts.clientId)}</p>
${opts.redirectUri ? `<p class="muted">Redirect: ${escapeHtml(opts.redirectUri)}</p>` : ""}
<p>Requested scopes:</p><ul>${scopes}</ul>
<form method="POST" action="/api/consent/select">
  <input type="hidden" name="oauth_query" value="${escapeHtml(opts.oauthQuery)}" />
  <label>Company (tenant) to connect
    <select name="org_id" required>
      <option value="">Select a company...</option>
      ${orgOptions}
    </select>
  </label>
  <p class="muted">The selected company will be carried in the access token. Tools will only access this company's data.</p>
  <button type="submit" name="decision" value="allow">Allow</button>
  <button type="submit" name="decision" value="deny">Deny</button>
</form>
</div></body></html>`;
}
