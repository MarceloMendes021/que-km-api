import { PoolClient } from "pg";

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
