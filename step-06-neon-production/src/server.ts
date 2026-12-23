import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Identity } from "./identity.js";
import {
  answerBusinessQuestion,
  compareDesigns,
  createOrder,
  createOrderInput,
  describeSchema,
  getSalesSummary,
  listOrders,
  listOrdersInput,
  salesSummaryInput,
} from "./sales.js";
import { businessQuestionNames } from "./sales-questions.js";

function textResult(text: string, isError = false) {
  return {
    content: [{ type: "text" as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

const businessQuestionInput = z.object({
  question: z
    .enum(businessQuestionNames)
    .describe("The fixed sales question to use."),
});

export function createMcpServer(env: Env, identity: Identity): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-06",
    version: "1.0.0",
  });

  server.registerTool(
    "describe_schema",
    {
      title: "Describe Database Schema",
      description:
        "Describe the PostgreSQL tables, columns, keys, and checks in the public and staging schemas. Read-only; returns no sample rows.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => describeSchema(env, identity),
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer Business Question",
      description:
        "Answer one fixed sales question from the normalized PostgreSQL tables for the signed-in user's company. Read-only; returns rows and a short summary.",
      inputSchema: businessQuestionInput,
      annotations: { readOnlyHint: true },
    },
    async ({ question }) => answerBusinessQuestion(env, identity, question),
  );

  server.registerTool(
    "list_orders",
    {
      title: "List Orders",
      description:
        "List orders for the signed-in user's company, newest first, with optional date range, customer and product filters and cursor pagination. Returns a small page of orders with item counts, units, revenue and an opaque nextCursor. Read-only.",
      inputSchema: listOrdersInput,
      annotations: { readOnlyHint: true },
    },
    async (input) => listOrders(env, identity, input),
  );

  server.registerTool(
    "get_sales_summary",
    {
      title: "Get Sales Summary",
      description:
        "Summarize sales totals for the signed-in user's company grouped by month, product, or customer. Read-only; returns aggregated rows capped to fit the model's context.",
      inputSchema: salesSummaryInput,
      annotations: { readOnlyHint: true },
    },
    async (input) => getSalesSummary(env, identity, input),
  );

  server.registerTool(
    "create_order",
    {
      title: "Create Order",
      description:
        "Create a new order and its order items in one transaction for the signed-in user's company. Validates the customer and products against the company and copies each product's current database price into unit_price. Writes to the database; not read-only.",
      inputSchema: createOrderInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input) => createOrder(env, identity, input),
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare Flat and Normalized Designs",
      description:
        "Run one fixed sales question against both the flat sheet and the normalized tables for the signed-in user's company and report row counts, revenue, and design anomalies. Read-only.",
      inputSchema: businessQuestionInput,
      annotations: { readOnlyHint: true },
    },
    async ({ question }) => compareDesigns(env, identity, question),
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description: "Admin-only. List members of the selected company. Non-admin members receive an error.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      // Role comes from the membership table lookup done on every /mcp request.
      if (identity.role !== "admin" && identity.role !== "owner") {
        return textResult("Forbidden: admin role required for this company.", true);
      }
      try {
        const { drizzle } = await import("drizzle-orm/d1");
        const { eq } = await import("drizzle-orm");
        const schema = await import("./auth-schema.js");
        const db = drizzle(env.DB, { schema });
        const members = await db
          .select({
            userId: schema.member.userId,
            role: schema.member.role,
            createdAt: schema.member.createdAt,
            email: schema.user.email,
            name: schema.user.name,
          })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
          .where(eq(schema.member.organizationId, identity.orgId));

        const text = members
          .map((m) => `- ${m.name || m.email} (${m.email}) — ${m.role}`)
          .join("\n");
        return {
          content: [{ type: "text" as const, text: `Company members (${members.length}):\n${text}` }],
          structuredContent: members,
        };
      } catch (error) {
        return textResult(`Error listing members: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  return server;
}
