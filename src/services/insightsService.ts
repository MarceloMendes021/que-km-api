import { listFinishedByUserDate } from "../repositories/workdayRepository";
import { getDailyGoal } from "../repositories/insightsRepository";

export function calculateDailySummary(
  workdays: Array<{
    start_odometer: number | string;
    end_odometer: number | string | null;
    earnings_uber: number | string | null;
    earnings_99: number | string | null;
    earnings_particular: number | string | null;
  }>,
  configuredMinValuePerKm: number | null,
) {
  const grossEarnings = workdays.reduce(
    (total, workday) => total + toNumber(workday.earnings_uber) + toNumber(workday.earnings_99) + toNumber(workday.earnings_particular),
    0,
  );
  const totalKm = workdays.reduce(
    (total, workday) => total + Math.max(toNumber(workday.end_odometer) - toNumber(workday.start_odometer), 0),
    0,
  );
  const earningsPerKm = totalKm > 0 ? grossEarnings / totalKm : null;
  const minValuePerKm = configuredMinValuePerKm !== null && configuredMinValuePerKm > 0
    ? configuredMinValuePerKm
    : null;

  return {
    grossEarnings,
    totalKm,
    earningsPerKm,
    minValuePerKm,
    goalReached: minValuePerKm !== null && earningsPerKm !== null
      ? earningsPerKm >= minValuePerKm
      : null,
  };
}

export async function getDailySummary(userId: string, date: string) {
  const [workdays, configuredMinValuePerKm] = await Promise.all([
    listFinishedByUserDate(userId, date),
    getDailyGoal(userId),
  ]);
  const summary = calculateDailySummary(
    workdays,
    configuredMinValuePerKm === null ? null : Number(configuredMinValuePerKm),
  );
  return {
    date,
    grossEarnings: summary.grossEarnings.toFixed(2),
    totalKm: summary.totalKm.toFixed(2),
    earningsPerKm: summary.earningsPerKm?.toFixed(2) ?? null,
    minValuePerKm: summary.minValuePerKm?.toFixed(2) ?? null,
    goalReached: summary.goalReached,
  };
}

function toNumber(value: number | string | null): number {
  return value === null ? 0 : Number(value);
}
