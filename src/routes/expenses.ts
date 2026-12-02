import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { dateSchema, monthSchema } from "../schemas/common";
import { createExpense, deleteExpense, listExpenses, updateExpense } from "../services/expenseService";

const router = Router();
const idempotencyKeySchema = z.string().uuid().optional();

const createExpenseSchema = z.object({
  category: z.enum(["fuel", "food", "maintenance", "fine", "rental", "financing", "insurance", "other"]),
  amount: z.number().min(0.01),
  description: z.string().optional(),
  date: dateSchema,
  payment_method: z.enum(["pix", "credit", "debit", "cash"]).optional(),
});

/**
 * @swagger
 * /api/expenses:
 *   get:
 *     summary: Lista despesas do mês
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         required: true
 *         schema:
 *           type: string
 *           example: 2026-07
 *         description: Mês no formato YYYY-MM
 *     responses:
 *       200:
 *         description: Lista de despesas
 *       400:
 *         description: Mês não informado
 *       401:
 *         description: Não autorizado
 */
router.get("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const month = monthSchema.parse(req.query.month);
    res.json(await listExpenses(req.userId!, month));
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/expenses:
 *   post:
 *     summary: Adiciona uma nova despesa
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Reutilize o mesmo UUID ao repetir a mesma criação.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [category, amount, date]
 *             properties:
 *               category:
 *                 type: string
 *                 enum: [fuel, food, maintenance, fine, rental, financing, insurance, other]
 *               amount:
 *                 type: number
 *                 example: 150.00
 *               description:
 *                 type: string
 *                 example: Gasolina posto Shell
 *               date:
 *                 type: string
 *                 example: 2026-07-20
 *               payment_method:
 *                 type: string
 *                 enum: [pix, credit, debit, cash]
 *     responses:
 *       201:
 *         description: Despesa criada
 *       401:
 *         description: Não autorizado
 *       409:
 *         description: Chave reutilizada com outro conteúdo
 */
router.post("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createExpenseSchema.parse(req.body);
    const idempotencyKey = idempotencyKeySchema.parse(req.get("Idempotency-Key"));
    res.status(201).json(await createExpense(req.userId!, data, idempotencyKey));
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/expenses/{id}:
 *   delete:
 *     summary: Remove uma despesa
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Despesa removida
 *       404:
 *         description: Despesa não encontrada
 *       401:
 *         description: Não autorizado
 */
router.delete("/:id", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    res.json(await deleteExpense(req.userId!, id));
  } catch (error) {
    next(error);
  }
});

const updateExpenseSchema = z.object({
  category: z.enum(["fuel", "food", "maintenance", "fine", "rental", "financing", "insurance", "other"]).optional(),
  amount: z.number().min(0.01).optional(),
  description: z.string().optional(),
  date: dateSchema.optional(),
  payment_method: z.enum(["pix", "credit", "debit", "cash"]).nullable().optional(),
});

/**
 * @swagger
 * /api/expenses/{id}:
 *   patch:
 *     summary: Atualiza uma despesa
 *     tags: [Expenses]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               category:
 *                 type: string
 *                 enum: [fuel, food, maintenance, fine, rental, financing, insurance, other]
 *               amount:
 *                 type: number
 *               description:
 *                 type: string
 *               date:
 *                 type: string
 *                 example: 2026-07-20
 *               payment_method:
 *                 type: string
 *                 enum: [pix, credit, debit, cash]
 *     responses:
 *       200:
 *         description: Despesa atualizada
 *       404:
 *         description: Despesa não encontrada
 *       401:
 *         description: Não autorizado
 */
router.patch("/:id", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const data = updateExpenseSchema.parse(req.body);
    res.json(await updateExpense(req.userId!, id, data));
  } catch (error) {
    next(error);
  }
});

export default router;
