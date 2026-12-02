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
