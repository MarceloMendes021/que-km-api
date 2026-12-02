import { db } from "../db/client";

export async function getDailyGoal(userId: string): Promise<string | null> {
  const result = await db.query<{ min_value_per_km: string | null }>(
    "SELECT min_value_per_km::text FROM journey_configs WHERE user_id = $1",
    [userId],
  );
  return result.rows[0]?.min_value_per_km ?? null;
}

export interface MonthlyInsightsInputs {
  workdays: { worked_days: string; total_earnings: string; total_km: string };
  expenses: { total_expenses: string };
  earningsByApp: { uber: string; "99": string; particular: string };
  config: { month_goal: string | null; planned_days: number | null; min_value_per_km: string | null } | null;
}

export async function getMonthlyInputs(userId: string, month: string): Promise<MonthlyInsightsInputs> {
  const [workdaysResult, expensesResult, configResult] = await Promise.all([
    db.query<MonthlyInsightsInputs["workdays"] & MonthlyInsightsInputs["earningsByApp"]>(
      `SELECT COUNT(DISTINCT date)::text AS worked_days,
         COALESCE(SUM(COALESCE(earnings_uber, 0) + COALESCE(earnings_99, 0) + COALESCE(earnings_particular, 0)), 0)::text AS total_earnings,
         COALESCE(SUM(end_odometer - start_odometer), 0)::text AS total_km,
         COALESCE(SUM(earnings_uber), 0)::text AS uber,
         COALESCE(SUM(earnings_99), 0)::text AS "99",
         COALESCE(SUM(earnings_particular), 0)::text AS particular
       FROM workdays
       WHERE user_id = $1 AND status = 'finished' AND TO_CHAR(date, 'YYYY-MM') = $2`,
      [userId, month],
    ),
    db.query<MonthlyInsightsInputs["expenses"]>(
      `SELECT COALESCE(SUM(amount), 0)::text AS total_expenses
       FROM expenses WHERE user_id = $1 AND TO_CHAR(date, 'YYYY-MM') = $2`,
      [userId, month],
    ),
    db.query<NonNullable<MonthlyInsightsInputs["config"]>>(
      `SELECT month_goal::text, planned_days, min_value_per_km::text
       FROM journey_configs WHERE user_id = $1`,
      [userId],
    ),
  ]);
  return {
    workdays: workdaysResult.rows[0],
    expenses: expensesResult.rows[0],
    earningsByApp: workdaysResult.rows[0],
    config: configResult.rows[0] ?? null,
  };
}
