import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { monthSchema } from "../schemas/common";
import {
  deleteWorkday as deleteWorkdayService,
  finishWorkday,
  getWorkdayDetail,
  getActiveWorkday,
  listWorkdays,
  startWorkday,
  updateWorkday as updateWorkdayService,
  workdayEtag,
} from "../services/workdayService";

const router = Router();

const startWorkdaySchema = z.object({
  start_odometer: z.number().min(0),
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
 *         description: Já existe uma jornada ativa
 *       401:
 *         description: Não autorizado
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
 *     summary: Retorna a jornada ativa do usuário
 *     tags: [Workdays]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Jornada ativa ou null
 *       401:
 *         description: Não autorizado
 */
router.get("/active", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getActiveWorkday(req.userId!));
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
 *         description: Jornada não encontrada
 *       401:
 *         description: Não autorizado
 */
router.patch("/:id/finish", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const data = finishWorkdaySchema.parse(req.body);
    const result = await finishWorkday(req.userId!, id, data);
    res.json({
      ...result.workday,
      ...result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/workdays:
 *   get:
 *     summary: Lista jornadas finalizadas do mês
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
 *         description: Mês no formato YYYY-MM
 *     responses:
 *       200:
 *         description: Lista de jornadas
 *       400:
 *         description: Mês não informado
 *       401:
 *         description: Não autorizado
 */
router.get("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const month = monthSchema.parse(req.query.month);
    res.json(await listWorkdays(req.userId!, month));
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
 *       - in: header
 *         name: If-Match
 *         required: true
 *         schema:
 *           type: string
 *         description: ETag forte no formato "workday-{id}-v{version}", retornado por GET /api/workdays/{id}.
 *     responses:
 *       200:
 *         description: Jornada removida
 *       412:
 *         description: A jornada foi alterada desde a última leitura
 *       428:
 *         description: Cabeçalho If-Match obrigatório
 *       404:
 *         description: Jornada não encontrada
 *       401:
 *         description: Não autorizado
 */
/**
 * @swagger
 * /api/workdays/{id}:
 *   get:
 *     summary: Consulta uma jornada encerrada e sua versão atual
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
 *         description: Detalhes da jornada e resumo diário; o cabeçalho ETag pode ser usado em If-Match para editar ou excluir
 *         headers:
 *           ETag:
 *             schema:
 *               type: string
 *             description: Versão atual da jornada para uso em If-Match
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
    const id = req.params.id as string;
    const expectedVersion = expectedVersionFromHeader(req.get("If-Match"), id);
    res.json(await deleteWorkdayService(req.userId!, id, expectedVersion));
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
 *       - in: header
 *         name: If-Match
 *         required: true
 *         schema:
 *           type: string
 *         description: ETag forte retornado por GET /api/workdays/{id}.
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
 *         headers:
 *           ETag:
 *             schema:
 *               type: string
 *             description: Nova versão da jornada para uso em If-Match
 *       412:
 *         description: A jornada foi alterada desde a última leitura
 *       428:
 *         description: Cabeçalho If-Match obrigatório
 *       404:
 *         description: Jornada não encontrada
 *       401:
 *         description: Não autorizado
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
