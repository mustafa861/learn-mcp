import {
  buildListOrdersQuery,
  createOrderSql,
  designComparisonSql,
} from "../src/sales.js";
import {
  businessQuestions,
  businessQuestionNames,
} from "../src/sales-questions.js";

export type BusinessQuery = {
  name: string;
  sql: string;
};

const orgFilter = /\borg_id\s*=\s*\$1\b/i;
const orgInsert =
  /\binsert\s+into\s+[\w."]+\s*\([^)]*\borg_id\b[^)]*\)\s*values\s*\(\s*\$1\b/i;

export function hasOrgFilter(sql: string): boolean {
  const withoutStrings = sql.replace(/'(?:''|[^'])*'/g, "''");
  return orgFilter.test(withoutStrings) || orgInsert.test(withoutStrings);
}

export function findQueriesWithoutOrgFilter(
  queries: BusinessQuery[],
): BusinessQuery[] {
  return queries.filter((query) => !hasOrgFilter(query.sql));
}

export function collectBusinessQueries(): BusinessQuery[] {
  const queries: BusinessQuery[] = [];

  for (const question of businessQuestionNames) {
    const definition = businessQuestions[question];
    queries.push({
      name: `businessQuestions.${question}.normalizedSql`,
      sql: definition.normalizedSql,
    });
    queries.push({
      name: `businessQuestions.${question}.flatSql`,
      sql: definition.flatSql,
    });
  }

  queries.push({
    name: "designComparisonSql.audit",
    sql: designComparisonSql.audit,
  });
  queries.push({
    name: "designComparisonSql.cityConflicts",
    sql: designComparisonSql.cityConflicts,
  });

  for (const [name, sql] of Object.entries(createOrderSql)) {
    queries.push({ name: `createOrderSql.${name}`, sql });
  }

  const listQuery = buildListOrdersQuery(
    "org_filter_check",
    {
      fromDate: "2025-01-01",
      toDate: "2025-12-31",
      customerId: "customer_filter_check",
      productId: "product_filter_check",
      limit: 20,
    },
    { orderDate: "2025-06-01", orderId: "order_filter_check" },
  );
  queries.push({ name: "buildListOrdersQuery", sql: listQuery.sql });

  return queries;
}
