import { createHash } from "node:crypto";
import { ExpenseCreate } from "../repositories/expenseRepository";

export function fingerprintExpenseRequest(data: Partial<ExpenseCreate>): string {
  const normalized = {
    category: data.category ?? null,
    amount: data.amount ?? null,
    description: data.description ?? null,
    date: data.date ?? null,
    payment_method: data.payment_method ?? null,
  };

  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}
