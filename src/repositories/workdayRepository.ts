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
    `SELECT * FROM workdays
     WHERE user_id = $1 AND date = $2 AND status = 'finished'
     ORDER BY created_at ASC`,
    [userId, date],
  );
  return result.rows;
}
