-- Notificações push do app do visitante: cada aparelho acompanha um convite.
CREATE TABLE "VisitorPushSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inviteId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VisitorPushSubscription_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "Invite" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VisitorPushSubscription_inviteId_endpoint_key" ON "VisitorPushSubscription"("inviteId", "endpoint");
