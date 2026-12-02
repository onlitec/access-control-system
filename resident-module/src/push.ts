import webpush from 'web-push';
import { config } from './config';
import { prisma } from './db';

let configured = false;

export function pushEnabled(): boolean {
    return Boolean(config.vapid.publicKey && config.vapid.privateKey);
}

function setup() {
    if (configured) return;
    webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
    configured = true;
}

export interface SubscriptionInput {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
}

function parseSubscription(sub: SubscriptionInput): { endpoint: string; p256dh: string; auth: string } {
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh : '';
    const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth : '';
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || p256dh.length > 200 || !auth || auth.length > 100) {
        throw new Error('Inscrição inválida.');
    }
    return { endpoint, p256dh, auth };
}

export async function saveSubscription(residentId: string, sub: SubscriptionInput, userAgent?: string): Promise<void> {
    const { endpoint, p256dh, auth } = parseSubscription(sub);
    const ua = userAgent?.slice(0, 200) || null;
    await prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { residentId, endpoint, p256dh, auth, userAgent: ua },
        update: { residentId, p256dh, auth, userAgent: ua },
    });
}

/** Aparelho do visitante que quer ser avisado da decisão sobre um convite. Limite de aparelhos por convite. */
export async function saveVisitorSubscription(inviteId: string, sub: SubscriptionInput): Promise<void> {
    const { endpoint, p256dh, auth } = parseSubscription(sub);
    const existing = await prisma.visitorPushSubscription.count({ where: { inviteId } });
    const same = await prisma.visitorPushSubscription.findUnique({ where: { inviteId_endpoint: { inviteId, endpoint } } });
    if (!same && existing >= 5) throw new Error('Limite de aparelhos para este convite.');
    await prisma.visitorPushSubscription.upsert({
        where: { inviteId_endpoint: { inviteId, endpoint } },
        create: { inviteId, endpoint, p256dh, auth },
        update: { p256dh, auth },
    });
}

export async function removeSubscription(residentId: string, endpoint: string): Promise<void> {
    await prisma.pushSubscription.deleteMany({ where: { residentId, endpoint } });
}

type PushTarget = { endpoint: string; p256dh: string; auth: string };
type Payload = { title: string; body: string; url?: string; tag?: string };

async function deliver(subs: PushTarget[], payload: Payload, onGone: (endpoint: string) => Promise<unknown>): Promise<number> {
    setup();
    let sent = 0;
    await Promise.all(
        subs.map(async (s) => {
            try {
                await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
                sent++;
            } catch (err: any) {
                if (err?.statusCode === 404 || err?.statusCode === 410) {
                    await onGone(s.endpoint);
                } else {
                    console.error('[push] falha:', err?.statusCode || err?.message);
                }
            }
        }),
    );
    return sent;
}

/** Envia push a todos os aparelhos dos moradores. Inscrições expiradas (404/410) são apagadas. */
export async function sendPush(residentIds: string[], payload: Payload): Promise<number> {
    if (!pushEnabled() || residentIds.length === 0) return 0;
    const subs = await prisma.pushSubscription.findMany({ where: { residentId: { in: residentIds } } });
    return deliver(subs, payload, (endpoint) => prisma.pushSubscription.deleteMany({ where: { endpoint } }));
}

/** Envia push aos aparelhos do visitante que acompanham este convite. */
export async function sendVisitorPush(inviteId: string, payload: Payload): Promise<number> {
    if (!pushEnabled()) return 0;
    const subs = await prisma.visitorPushSubscription.findMany({ where: { inviteId } });
    return deliver(subs, payload, (endpoint) => prisma.visitorPushSubscription.deleteMany({ where: { inviteId, endpoint } }));
}
