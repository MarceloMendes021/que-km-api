import { BadRequestError, NotFoundError } from "../middleware/errorHandler";
import {
  createIndependent,
  createIndependentIdempotently,
  deleteIndependentById,
  ExpenseCreate,
  ExpenseUpdate,
  listByUserMonth,
  updateIndependentById,
} from "../repositories/expenseRepository";
import { fingerprintExpenseRequest } from "./expenseIdempotency";

export function listExpenses(userId: string, month: string) {
  return listByUserMonth(userId, month);
}

export function createExpense(userId: string, data: ExpenseCreate, idempotencyKey?: string) {
  if (!idempotencyKey) return createIndependent(userId, data);
  return createIndependentIdempotently(userId, idempotencyKey, fingerprintExpenseRequest(data), data);
}

export async function updateExpense(userId: string, expenseId: string, data: ExpenseUpdate) {
  if (Object.keys(data).length === 0) throw new BadRequestError("Informe ao menos um campo para atualizar.");
  const expense = await updateIndependentById(userId, expenseId, data);
  if (!expense) throw new NotFoundError("Despesa independente não encontrada");
  return expense;
}

export async function deleteExpense(userId: string, expenseId: string) {
  const deleted = await deleteIndependentById(userId, expenseId);
  if (!deleted) throw new NotFoundError("Despesa independente não encontrada");
  return { deleted: true };
}
