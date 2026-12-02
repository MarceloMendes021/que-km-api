import { PoolClient } from "pg";
import { db } from "../db/client";

export interface ExpenseRecord {
  id: string;
  user_id: string;
  workday_id: string | null;
  category: string;
  amount: string;
  description: string | null;
  date: string;
  payment_method: string | null;
  created_at: Date;
}

export type ExpenseCreate = {
  category: string;
  amount: number;
  description?: string;
  date: string;
  payment_method?: string | null;
};
export type ExpenseUpdate = Partial<ExpenseCreate>;
export type WorkdayExpenseGroup = "fuel" | "food" | "other";
export type WorkdayExpenseTotals = Record<WorkdayExpenseGroup, number>;

type ExpenseInsertExecutor = (query: string, values: unknown[]) => Promise<ExpenseRecord | undefined>;

async function insertIndependent(
  execute: ExpenseInsertExecutor,
  userId: string,
  data: ExpenseCreate,
): Promise<ExpenseRecord> {
  const expense = await execute(
    `INSERT INTO expenses (user_id, category, amount, description, date, payment_method)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [userId, data.category, data.amount, data.description ?? null, data.date, data.payment_method ?? null],
  );
  if (!expense) throw new Error("Expense insert did not return a record.");
  return expense;
}

export async function listByUserMonth(userId: string, month: string): Promise<ExpenseRecord[]> {
  const result = await db.query<ExpenseRecord>(
    `SELECT * FROM expenses
     WHERE user_id = $1 AND TO_CHAR(date, 'YYYY-MM') = $2
     ORDER BY date DESC, created_at DESC`,
    [userId, month],
  );
  return result.rows;
}

export async function createIndependent(userId: string, data: ExpenseCreate): Promise<ExpenseRecord> {
  return insertIndependent(
    (query, values) => db.query<ExpenseRecord>(query, values).then((result) => result.rows[0]),
    userId,
    data,
  );
}

export async function updateIndependentById(
  userId: string,
  expenseId: string,
  data: ExpenseUpdate,
): Promise<ExpenseRecord | null> {
  const fields = Object.keys(data) as Array<keyof ExpenseUpdate>;
  if (fields.length === 0) return null;

  const values = fields.map((field) => data[field]);
  const setClause = fields.map((field, index) => `${field} = $${index + 1}`).join(", ");
  const result = await db.query<ExpenseRecord>(
    `UPDATE expenses SET ${setClause}
     WHERE id = $${fields.length + 1} AND user_id = $${fields.length + 2}
       AND workday_id IS NULL
     RETURNING *`,
    [...values, expenseId, userId],
  );
  return result.rows[0] ?? null;
}

export async function deleteIndependentById(userId: string, expenseId: string): Promise<boolean> {
  const result = await db.query(
    `DELETE FROM expenses
     WHERE id = $1 AND user_id = $2 AND workday_id IS NULL
     RETURNING id`,
    [expenseId, userId],
  );
  return result.rowCount === 1;
}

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
