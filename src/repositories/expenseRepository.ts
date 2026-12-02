import { PoolClient } from "pg";
import { db } from "../db/client";

export type WorkdayExpenseGroup = "fuel" | "food" | "other";
export type WorkdayExpenseTotals = Record<WorkdayExpenseGroup, number>;

export async function replaceWorkdayGroups(
  client: PoolClient,
  userId: string,
  workdayId: string,
  date: string,
  totals: WorkdayExpenseTotals,
): Promise<void> {
  const groups: WorkdayExpenseGroup[] = ["fuel", "food", "other"];
  for (const category of groups) {
    await client.query(
      "DELETE FROM expenses WHERE user_id = $1 AND workday_id = $2 AND category = $3",
      [userId, workdayId, category],
    );
    const amount = totals[category];
    if (amount > 0) {
      await client.query(
        `INSERT INTO expenses (user_id, workday_id, category, amount, date)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, workdayId, category, amount, date],
      );
    }
  }
}

export async function getWorkdayTotals(
  userId: string,
  workdayId: string,
  client: PoolClient | typeof db = db,
): Promise<WorkdayExpenseTotals> {
  const result = await client.query<{ category: WorkdayExpenseGroup; total: string }>(
    `SELECT category, COALESCE(SUM(amount), 0)::text AS total
     FROM expenses
     WHERE user_id = $1 AND workday_id = $2 AND category IN ('fuel', 'food', 'other')
     GROUP BY category`,
    [userId, workdayId],
  );
  const totals: WorkdayExpenseTotals = { fuel: 0, food: 0, other: 0 };
  for (const row of result.rows) totals[row.category] = Number(row.total);
  return totals;
}

export async function deleteWorkdayExpenses(client: PoolClient, userId: string, workdayId: string): Promise<void> {
  await client.query(
    "DELETE FROM expenses WHERE user_id = $1 AND workday_id = $2",
    [userId, workdayId],
  );
}
