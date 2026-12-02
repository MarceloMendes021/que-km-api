import { db } from "../db/client";

export interface JourneyConfigRecord {
  id: string;
  user_id: string;
  car_model: string | null;
  fuel_type: string | null;
  avg_consumption: string | null;
  month_goal: string | null;
  planned_days: number | null;
  min_value_per_km: string | null;
  updated_at: Date;
}

export interface JourneyConfigWrite {
  car_model?: string | null;
  fuel_type?: string | null;
  avg_consumption?: number | null;
  month_goal?: number | null;
  planned_days?: number | null;
  min_value_per_km?: number | null;
}

export async function findByUserId(userId: string): Promise<JourneyConfigRecord | null> {
  const result = await db.query<JourneyConfigRecord>(
    "SELECT * FROM journey_configs WHERE user_id = $1",
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function upsertForUser(userId: string, data: JourneyConfigWrite): Promise<JourneyConfigRecord> {
  const result = await db.query<JourneyConfigRecord>(
    `INSERT INTO journey_configs (
       user_id, car_model, fuel_type, avg_consumption, month_goal, planned_days, min_value_per_km
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET
       car_model = EXCLUDED.car_model,
       fuel_type = EXCLUDED.fuel_type,
       avg_consumption = EXCLUDED.avg_consumption,
       month_goal = EXCLUDED.month_goal,
       planned_days = EXCLUDED.planned_days,
       min_value_per_km = EXCLUDED.min_value_per_km,
       updated_at = NOW()
     RETURNING *`,
    [
      userId,
      data.car_model,
      data.fuel_type,
      data.avg_consumption,
      data.month_goal,
      data.planned_days,
      data.min_value_per_km,
    ],
  );
  return result.rows[0];
}
