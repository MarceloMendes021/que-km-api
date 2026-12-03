import { getMonthlyInputs } from "../repositories/insightsRepository";
import { listFinishedByUserDate } from "../repositories/workdayRepository";
import { getJourneyConfig } from "./journeyConfigService";

type DailyWorkdayInput = {
  status: string;
  start_odometer: number | string;
  end_odometer: number | string | null;
  earnings_uber: number | string | null;
  earnings_99: number | string | null;
  earnings_particular: number | string | null;
};

export function calculateDailySummary(workdays: DailyWorkdayInput[], configuredMinValuePerKm: number | null) {
  const finishedWorkdays = workdays.filter((workday) => workday.status === "finished");
  const grossEarnings = finishedWorkdays.reduce(
    (total, workday) => total + toNumber(workday.earnings_uber) + toNumber(workday.earnings_99) + toNumber(workday.earnings_particular),
    0,
  );
  const totalKm = finishedWorkdays.reduce(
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
  const [workdays, config] = await Promise.all([
    listFinishedByUserDate(userId, date),
    getJourneyConfig(userId),
  ]);
  const summary = calculateDailySummary(
    workdays,
    config?.min_value_per_km === null || config?.min_value_per_km === undefined
      ? null
      : Number(config.min_value_per_km),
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

function toNumber(value: number | string | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

export function calculateDaysRemainingInMonth(month: string, now = new Date()): number {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const nowParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  })
    .formatToParts(now)
    .reduce<Record<string, number>>((parts, part) => {
      if (part.type !== "literal") parts[part.type] = Number(part.value);
      return parts;
    }, {});
  const requestedMonthIndex = year * 12 + monthNumber;
  const currentMonthIndex = nowParts.year * 12 + nowParts.month;
  if (requestedMonthIndex < currentMonthIndex) return 0;
  if (requestedMonthIndex > currentMonthIndex) return daysInMonth;
  return Math.max(daysInMonth - nowParts.day, 0);
}

export async function getMonthlyInsights(userId: string, month: string, now = new Date()) {
  const inputs = await getMonthlyInputs(userId, month);
  const totalEarnings = toNumber(inputs.workdays.total_earnings);
  const totalExpenses = toNumber(inputs.expenses.total_expenses);
  const totalKm = toNumber(inputs.workdays.total_km);
  const workedDays = Number(inputs.workdays.worked_days);
  const netProfit = totalEarnings - totalExpenses;
  const monthGoal = toNumber(inputs.config?.month_goal);
  const plannedDays = Number(inputs.config?.planned_days ?? 0);
  const averageProfitPerDay = workedDays > 0 ? netProfit / workedDays : 0;
  const averageEarningsPerKm = totalKm > 0 ? totalEarnings / totalKm : 0;
  const daysRemainingInMonth = calculateDaysRemainingInMonth(month, now);

  const minValuePerKm = toNumber(inputs.config?.min_value_per_km);
  const averageKmPerDay = workedDays > 0 ? totalKm / workedDays : 0;
  const estimatedRemainingKm = averageKmPerDay * daysRemainingInMonth;
  const accumulatedDeficit = totalKm * (minValuePerKm - averageEarningsPerKm);
  const correctionPerKm = estimatedRemainingKm > 0 ? Math.max(accumulatedDeficit, 0) / estimatedRemainingKm : 0;
  const suggestedMinPerKm = minValuePerKm + correctionPerKm;

  return {
    totalEarnings,
    totalExpenses,
    netProfit,
    workedDays,
    plannedDays,
    monthGoal,
    averageProfitPerDay,
    averageEarningsPerKm,
    suggestedMinPerKm,
    daysRemainingInMonth,
    totalKm,
    earningsByApp: [
      { app: "Uber", value: toNumber(inputs.earningsByApp.uber) },
      { app: "99", value: toNumber(inputs.earningsByApp["99"]) },
      { app: "Particular", value: toNumber(inputs.earningsByApp.particular) },
    ],
  };
}
