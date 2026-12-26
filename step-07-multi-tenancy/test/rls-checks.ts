export function isTenantPolicyExpression(expression: string | null): boolean {
  if (!expression) return false;
  const normalized = expression.toLowerCase();
  return (
    normalized.trim() !== "true" &&
    normalized.includes("org_id") &&
    normalized.includes("current_setting") &&
    normalized.includes("app.tenant_id")
  );
}
