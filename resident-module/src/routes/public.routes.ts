import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { HttpError } from '../invites/errors';
import { findInviteByToken, inviteState, registerVisit, dayInTz } from '../invites/service';
import { config } from '../config';
import { pushEnabled, saveVisitorSubscription } from '../push';

const router = Router();

const readLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
const writeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Tente novamente mais tarde.' },
});

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

/** Dados mínimos para o formulário e a página de status; nada além do que o visitante já informou. */
router.get('/invite/:token', readLimiter, wrap(async (req, res) => {
    const invite = await findInviteByToken(req.params.token);
    if (!invite) throw new HttpError(404, 'Convite não encontrado.');
    const visit = invite.visit;
    res.set('Cache-Control', 'no-store').json({
        state: inviteState(invite),
        type: invite.type,
        residentName: invite.residentName.split(' ')[0],
        allowVehicle: invite.allowVehicle,
        validFrom: dayInTz(invite.validFrom),
        validUntil: dayInTz(invite.validUntil),
        visit: visit
            ? {
                status: visit.status === 'APPROVING' ? 'PENDING_APPROVAL' : visit.status,
                name: visit.name,
                visitDate: visit.visitDate,
                rejectReason: visit.status === 'REJECTED' ? visit.rejectReason : null,
            }
            : null,
    });
}));

router.post('/invite/:token/register', writeLimiter, wrap(async (req, res) => {
    const visit = await registerVisit(req.params.token, req.body ?? {});
    res.status(201).json({ status: visit.status });
}));

/** Chave pública VAPID para o app do visitante pedir notificações. */
router.get('/push/key', readLimiter, (_req, res) => {
    res.json({ enabled: pushEnabled(), publicKey: pushEnabled() ? config.vapid.publicKey : null });
});

const pushLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

/** O visitante pede aviso da decisão. Só depois de se cadastrar e enquanto a visita estiver em aberto. */
router.post('/invite/:token/push', pushLimiter, wrap(async (req, res) => {
    if (!pushEnabled()) throw new HttpError(503, 'Notificações não estão ativas neste condomínio.');
    const invite = await findInviteByToken(req.params.token);
    if (!invite || !invite.visit) throw new HttpError(404, 'Convite não encontrado.');
    if (!['PENDING_APPROVAL', 'APPROVING', 'APPROVED'].includes(invite.visit.status)) throw new HttpError(409, 'Esta visita já foi encerrada.');
    try {
        await saveVisitorSubscription(invite.id, req.body ?? {});
    } catch (err: any) {
        throw new HttpError(400, err.message);
    }
    res.status(204).end();
}));

export default router;
