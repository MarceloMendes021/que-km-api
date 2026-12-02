import { db } from "../db/client";

export async function getDailyGoal(userId: string): Promise<string | null> {
  const result = await db.query<{ min_value_per_km: string | null }>(
    "SELECT min_value_per_km::text FROM journey_configs WHERE user_id = $1",
    [userId],
  );
  return result.rows[0]?.min_value_per_km ?? null;
}
