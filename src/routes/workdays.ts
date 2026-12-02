import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { db } from "../db/client";
import { finishWorkday, startWorkday } from "../services/workdayService";
import { BadRequestError } from "../middleware/errorHandler";
import { getWorkdayDetail, updateWorkday as updateWorkdayService, workdayEtag } from "../services/workdayService";

const router = Router();

const startWorkdaySchema = z.object({
  start_odometer: z.number(),
});

const finishWorkdaySchema = z.object({
  end_odometer: z.number().min(0),
  earnings_uber: z.number().min(0).default(0),
  earnings_99: z.number().min(0).default(0),
  earnings_particular: z.number().min(0).default(0),
  expenses_fuel: z.number().min(0).default(0),
  expenses_food: z.number().min(0).default(0),
  expenses_other: z.number().min(0).default(0),
});

/**
 * @swagger
 * /api/workdays:
 *   post:
 *     summary: Inicia uma nova jornada
 *     tags: [Workdays]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [start_odometer]
 *             properties:
 *               start_odometer:
 *                 type: number
 *                 example: 45230
 *     responses:
 *       201:
 *         description: Jornada iniciada
 *       400:
 *         description: JÃ¡ existe uma jornada ativa
 *       401:
 *         description: NÃ£o autorizado
 */
router.post("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { start_odometer } = startWorkdaySchema.parse(req.body);
    res.status(201).json(await startWorkday(req.userId!, start_odometer));
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/workdays/active:
 *   get:
 *     summary: Retorna a jornada ativa do usuÃ¡rio
 *     tags: [Workdays]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Jornada ativa ou null
 *       401:
 *         description: NÃ£o autorizado
 */
router.get("/active", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await db.query(
      `SELECT * FROM workdays 
       WHERE user_id = $1 AND status = 'active'`,
      [req.userId],
    );

    res.json(result.rows[0] ?? null);
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/workdays/{id}/finish:
 *   patch:
 *     summary: Encerra a jornada com ganhos e despesas
 *     tags: [Workdays]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [end_odometer]
 *             properties:
 *               end_odometer:
 *                 type: number
 *                 example: 45530
 *               earnings_uber:
 *                 type: number
 *                 example: 150.00
 *               earnings_99:
 *                 type: number
 *                 example: 80.00
 *               earnings_particular:
 *                 type: number
 *                 example: 0
 *               expenses_fuel:
 *                 type: number
 *                 example: 60.00
 *               expenses_food:
 *                 type: number
 *                 example: 20.00
 *               expenses_other:
 *                 type: number
 *                 example: 0
 *     responses:
 *       200:
 *         description: Jornada encerrada
 *       400:
 *         description: KM final menor que KM inicial
 *       404:
 *         description: Jornada nÃ£o encontrada
 *       401:
 *         description: NÃ£o autorizado
 */
router.patch("/:id/finish", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const data = finishWorkdaySchema.parse(req.body);
    res.json(await finishWorkday(req.userId!, id, data));
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/workdays:
 *   get:
 *     summary: Lista jornadas finalizadas do mÃªs
 *     tags: [Workdays]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: month
 *         required: true
 *         schema:
 *           type: string
 *           example: 2026-07
 *         description: MÃªs no formato YYYY-MM
 *     responses:
 *       200:
 *         description: Lista de jornadas
 *       400:
 *         description: MÃªs nÃ£o informado
 *       401:
 *         description: NÃ£o autorizado
 */
router.get("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { month } = req.query;

    if (!month || typeof month !== "string") {
      throw new BadRequestError("Informe o mÃªs no formato YYYY-MM");
    }

    const result = await db.query(
      `SELECT 
     w.*,
     (w.earnings_uber + w.earnings_99 + w.earnings_particular) as total_earnings,
     (end_odometer - start_odometer) as km_driven,
     COALESCE(SUM(e.amount), 0) as total_expenses,
     COALESCE(SUM(CASE WHEN e.category = 'fuel' THEN e.amount ELSE 0 END), 0) as expenses_fuel,
     COALESCE(SUM(CASE WHEN e.category = 'food' THEN e.amount ELSE 0 END), 0) as expenses_food,
     COALESCE(SUM(CASE WHEN e.category = 'other' THEN e.amount ELSE 0 END), 0) as expenses_other
   FROM workdays w
   LEFT JOIN expenses e ON e.workday_id = w.id
   WHERE w.user_id = $1
     AND w.status = 'finished'
     AND TO_CHAR(w.date, 'YYYY-MM') = $2
   GROUP BY w.id
   ORDER BY w.date DESC, w.created_at DESC`,
      [req.userId, month],
    );

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/workdays/{id}:
 *   delete:
 *     summary: Remove uma jornada e suas despesas
 *     tags: [Workdays]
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
 *         description: Jornada removida
 *       404:
 *         description: Jornada nÃ£o encontrada
 *       401:
 *         description: NÃ£o autorizado
 */
/**
 * @swagger
 * /api/workdays/{id}:
 *   get:
 *     summary: Consulta uma jornada finalizada e sua versão
 *     tags: [Workdays]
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
 *         description: Jornada e cabeçalho ETag da versão atual
 *       404:
 *         description: Jornada não encontrada
 *       401:
 *         description: Não autorizado
 */
router.get("/:id", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const workday = await getWorkdayDetail(req.userId!, id);
    res.setHeader("ETag", workdayEtag(workday.id, workday.version));
    res.json(workday);
  } catch (error) {
    next(error);
  }
});

router.delete("/:id", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    const workday = await db.query(`SELECT id FROM workdays WHERE id = $1 AND user_id = $2`, [id, req.userId]);

    if (!workday.rows[0]) {
      return res.status(404).json({ error: "Jornada nÃ£o encontrada" });
    }

    await db.query(`DELETE FROM expenses WHERE workday_id = $1`, [id]);

    await db.query(`DELETE FROM workdays WHERE id = $1`, [id]);

    res.json({ deleted: true });
  } catch (error) {
    next(error);
  }
});

const updateWorkdaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  start_odometer: z.number().min(0).optional(),
  end_odometer: z.number().min(0).optional(),
  earnings_uber: z.number().min(0).optional(),
  earnings_99: z.number().min(0).optional(),
  earnings_particular: z.number().min(0).optional(),
  expenses_fuel: z.number().min(0).optional(),
  expenses_food: z.number().min(0).optional(),
  expenses_other: z.number().min(0).optional(),
});

function expectedVersionFromHeader(ifMatch: string | undefined, workdayId: string): number | undefined {
  if (!ifMatch) return undefined;
  const escapedId = workdayId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = ifMatch.match(new RegExp(`^"workday-${escapedId}-v(\\d+)"$`));
  return match ? Number(match[1]) : -1;
}

/**
 * @swagger
 * /api/workdays/{id}:
 *   patch:
 *     summary: Atualiza ganhos e despesas de uma jornada finalizada
 *     tags: [Workdays]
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
 *               earnings_uber:
 *                 type: number
 *               earnings_99:
 *                 type: number
 *               earnings_particular:
 *                 type: number
 *               expenses_fuel:
 *                 type: number
 *               expenses_food:
 *                 type: number
 *               expenses_other:
 *                 type: number
 *     responses:
 *       200:
 *         description: Jornada atualizada
 *       404:
 *         description: Jornada nÃ£o encontrada
 *       401:
 *         description: NÃ£o autorizado
 */
router.patch("/:id", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const data = updateWorkdaySchema.parse(req.body);
    const expectedVersion = expectedVersionFromHeader(req.get("If-Match"), id);
    const result = await updateWorkdayService(req.userId!, id, expectedVersion, data);
    res.setHeader("ETag", workdayEtag(id, result.workday.version));
    res.json(result);
  } catch (error) {
    next(error);
  }
});

export default router;
