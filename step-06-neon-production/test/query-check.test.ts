import { describe, expect, it } from "vitest";
import {
  collectBusinessQueries,
  findQueriesWithoutOrgFilter,
  hasOrgFilter,
} from "./query-check.js";

describe("business query tenant filters", () => {
  it("finds org_id = $1 in every business query", () => {
    const queries = collectBusinessQueries();
    expect(queries.length).toBeGreaterThanOrEqual(28);
    expect(findQueriesWithoutOrgFilter(queries)).toEqual([]);
  });

  it("catches a query whose org_id filter is missing", () => {
    const missing = findQueriesWithoutOrgFilter([
      {
        name: "buggy query",
        sql: `SELECT *
              FROM orders
              WHERE order_id = $1`,
      },
    ]);

    expect(missing).toEqual([
      {
        name: "buggy query",
        sql: `SELECT *
              FROM orders
              WHERE order_id = $1`,
      },
    ]);
  });

  it("requires the company parameter in the first position", () => {
    expect(hasOrgFilter("SELECT * FROM orders WHERE org_id = $1")).toBe(true);
    expect(hasOrgFilter("SELECT * FROM orders WHERE org_id = $2")).toBe(false);
    expect(hasOrgFilter("SELECT * FROM orders WHERE order_id = $1")).toBe(false);
    expect(hasOrgFilter("SELECT 'org_id = $1' AS note FROM orders")).toBe(false);
    expect(
      hasOrgFilter(
        "INSERT INTO orders (org_id, order_id) VALUES ($1, $2)",
      ),
    ).toBe(true);
    expect(
      hasOrgFilter("INSERT INTO orders (order_id) VALUES ($1)"),
    ).toBe(false);
  });
});
