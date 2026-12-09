import { PoolClient } from "pg";
import { db } from "../db/client";

export interface WorkdayRecord {
  id: string;
  user_id: string;
  date: string;
  start_odometer: string;
  end_odometer: string | null;
  earnings_uber: string;
  earnings_99: string;
  earnings_particular: string;
  status: "active" | "finished";
  version: number;
  created_at: Date;
  updated_at: Date;
}

export async function withTransaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function lockUserForWorkdayStart(client: PoolClient, userId: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [userId]);
}

export async function findActiveByUserInTransaction(client: PoolClient, userId: string): Promise<WorkdayRecord | null> {
  const result = await client.query<WorkdayRecord>(
    `SELECT * FROM workdays WHERE user_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function createActive(
  client: PoolClient,
  userId: string,
  date: string,
  startOdometer: number,
): Promise<WorkdayRecord> {
  const result = await client.query<WorkdayRecord>(
    `INSERT INTO workdays (user_id, date, start_odometer, status)
     VALUES ($1, $2, $3, 'active')
     RETURNING *`,
    [userId, date, startOdometer],
  );
  return result.rows[0];
}

export interface FinishWorkdayInput {
  end_odometer: number;
  earnings_uber: number;
  earnings_99: number;
  earnings_particular: number;
}

export async function lockActiveById(
  client: PoolClient,
  userId: string,
  workdayId: string,
): Promise<WorkdayRecord | null> {
  const result = await client.query<WorkdayRecord>(
    `SELECT * FROM workdays
     WHERE id = $1 AND user_id = $2 AND status = 'active'
     FOR UPDATE`,
    [workdayId, userId],
  );
  return result.rows[0] ?? null;
}

export async function finishActive(
  client: PoolClient,
  userId: string,
  workdayId: string,
  input: FinishWorkdayInput,
): Promise<WorkdayRecord | null> {
  const result = await client.query<WorkdayRecord>(
    `UPDATE workdays SET
       end_odometer = $1,
       earnings_uber = $2,
       earnings_99 = $3,
       earnings_particular = $4,
       status = 'finished',
       updated_at = NOW()
     WHERE id = $5 AND user_id = $6 AND status = 'active'
       AND $1 > start_odometer
     RETURNING *`,
    [input.end_odometer, input.earnings_uber, input.earnings_99, input.earnings_particular, workdayId, userId],
  );
  return result.rows[0] ?? null;
}

export async function listFinishedByUserDate(userId: string, date: string): Promise<WorkdayRecord[]> {
  const result = await db.query<WorkdayRecord>(
    `SELECT id, user_id, date, start_odometer, end_odometer, earnings_uber, earnings_99,
       earnings_particular, status, version, created_at, updated_at
     FROM workdays WHERE user_id = $1 AND date = $2 AND status = 'finished'
     ORDER BY created_at ASC`,
    [userId, date],
  );
  return result.rows;
}

export type EditableWorkdayField =
  | "date"
  | "start_odometer"
  | "end_odometer"
  | "earnings_uber"
  | "earnings_99"
  | "earnings_particular";

export type WorkdayUpdate = {
  date?: string;
  start_odometer?: number;
  end_odometer?: number;
  earnings_uber?: number;
  earnings_99?: number;
  earnings_particular?: number;
};

export async function findActiveByUser(userId: string): Promise<WorkdayRecord | null> {
  const result = await db.query<WorkdayRecord>(
    `SELECT * FROM workdays
     WHERE user_id = $1 AND status = 'active'
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function listFinishedByUserMonth(userId: string, month: string): Promise<WorkdayRecord[]> {
  const result = await db.query<WorkdayRecord>(
    `SELECT w.*,
       (w.earnings_uber + w.earnings_99 + w.earnings_particular) AS total_earnings,
       (w.end_odometer - w.start_odometer) AS km_driven,
       COALESCE(SUM(e.amount), 0) AS total_expenses,
       COALESCE(SUM(e.amount) FILTER (WHERE e.category = 'fuel'), 0) AS expenses_fuel,
       COALESCE(SUM(e.amount) FILTER (WHERE e.category = 'food'), 0) AS expenses_food,
       COALESCE(SUM(e.amount) FILTER (WHERE e.category = 'other'), 0) AS expenses_other
     FROM workdays w
     LEFT JOIN expenses e ON e.workday_id = w.id AND e.user_id = w.user_id
     WHERE w.user_id = $1 AND w.status = 'finished' AND TO_CHAR(w.date, 'YYYY-MM') = $2
     GROUP BY w.id
     ORDER BY w.date DESC, w.created_at DESC`,
    [userId, month],
  );
  return result.rows;
}

export async function findByIdForUser(userId: string, workdayId: string): Promise<WorkdayRecord | null> {
  const result = await db.query<WorkdayRecord>(
    "SELECT * FROM workdays WHERE id = $1 AND user_id = $2",
    [workdayId, userId],
  );
  return result.rows[0] ?? null;
}

export async function lockFinishedById(
  client: PoolClient,
  userId: string,
  workdayId: string,
): Promise<WorkdayRecord | null> {
  const result = await client.query<WorkdayRecord>(
    `SELECT * FROM workdays
     WHERE id = $1 AND user_id = $2 AND status = 'finished'
     FOR UPDATE`,
    [workdayId, userId],
  );
  return result.rows[0] ?? null;
}

export async function updateFinishedWithVersion(
  client: PoolClient,
  userId: string,
  workdayId: string,
  expectedVersion: number,
  data: WorkdayUpdate,
): Promise<WorkdayRecord | null> {
  const allowedFields = new Set<EditableWorkdayField>([
    "date",
    "start_odometer",
    "end_odometer",
    "earnings_uber",
    "earnings_99",
    "earnings_particular",
  ]);
  const fields = Object.keys(data) as EditableWorkdayField[];
  if (fields.some((field) => !allowedFields.has(field))) throw new Error("Unsupported workday update field.");
  if (fields.length === 0) return null;
  const values = fields.map((field) => data[field]);
  const setClause = fields.map((field, index) => `${field} = $${index + 1}`).join(", ");
  const result = await client.query<WorkdayRecord>(
    `UPDATE workdays SET ${setClause}, version = version + 1, updated_at = NOW()
     WHERE id = $${fields.length + 1} AND user_id = $${fields.length + 2}
       AND status = 'finished' AND version = $${fields.length + 3}
     RETURNING *`,
    [...values, workdayId, userId, expectedVersion],
  );
  return result.rows[0] ?? null;
}

export async function deleteFinishedById(
  client: PoolClient,
  userId: string,
  workdayId: string,
): Promise<boolean> {
  const result = await client.query(
    `DELETE FROM workdays
     WHERE id = $1 AND user_id = $2 AND status = 'finished'
     RETURNING id`,
    [workdayId, userId],
  );
  return result.rowCount === 1;
}
