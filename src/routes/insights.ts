import { Router, Request, Response, NextFunction } from "express";
import { requireAuth } from "../middleware/auth";
import { BadRequestError } from "../middleware/errorHandler";
import { getMonthlyInsights } from "../services/insightsService";

const router = Router();

/**
 * @swagger
 * /api/insights:
 *   get:
 *     summary: Retorna métricas financeiras do mês
 *     tags: [Insights]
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
 *         description: Métricas calculadas com sucesso
 *       400:
 *         description: Mês não informado
 *       401:
 *         description: Não autorizado
 */
router.get("/", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { month } = req.query;
    if (!month || typeof month !== "string") {
      throw new BadRequestError("Informe o mês no formato YYYY-MM");
    }
    res.json(await getMonthlyInsights(req.userId!, month));
  } catch (error) {
    next(error);
  }
});

export default router;
