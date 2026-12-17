import { prisma } from "../database/prisma.js";
import type { createNotication } from "../types/createNotification.js";

export class NotificationRepository {
    constructor(){}

    async create(data:createNotication){
        await prisma.notification.create({data})
    }

    async findByUserId(userId: string, page: number, limit: number) {
        const where = { userId };
        const [notifications, total] = await Promise.all([
            prisma.notification.findMany({
                where,
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.notification.count({ where }),
        ]);

        return { notifications, total };
    }

    async markAsRead(userId: string, notificationId: string) {
        const result = await prisma.notification.updateMany({
            where: { id: notificationId, userId },
            data: { status: "read",readAt: new Date() },
        });
        return result.count > 0;
    }

    async markAllAsRead(userId: string) {
        return prisma.notification.updateMany({
            where: { userId, status: { not: "read" } },
            data: { status: "read", readAt: new Date() },
        });
    }

    async deleteNotification(userId: string, notificationId: string) {
        return prisma.notification.delete({
            where: { id: notificationId, userId },
        });
    }

    async deleteAllNotifications(userId: string) {
        return prisma.notification.deleteMany({
            where: {
                userId,
            },
        });
    }

    async claimEvent(eventKey: string): Promise<boolean> {
        const inserted = await prisma.$queryRaw<Array<{ event_key: string }>>`
            INSERT INTO notification_event_deliveries (event_key, status)
            VALUES (${eventKey}, 'processing')
            ON CONFLICT (event_key) DO NOTHING
            RETURNING event_key
        `;
        if (inserted.length === 1) return true;

        // Recover events left in processing by a crashed consumer.
        const reclaimed = await prisma.$queryRaw<Array<{ event_key: string }>>`
            UPDATE notification_event_deliveries
            SET status = 'processing', updated_at = NOW()
            WHERE event_key = ${eventKey}
              AND status = 'processing'
              AND updated_at < NOW() - INTERVAL '5 minutes'
            RETURNING event_key
        `;
        return reclaimed.length === 1;
    }

    async completeEvent(eventKey: string): Promise<void> {
        await prisma.$executeRaw`
            UPDATE notification_event_deliveries
            SET status = 'completed', updated_at = NOW()
            WHERE event_key = ${eventKey} AND status = 'processing'
        `;
    }

    async releaseEvent(eventKey: string): Promise<void> {
        await prisma.$executeRaw`
            DELETE FROM notification_event_deliveries
            WHERE event_key = ${eventKey} AND status = 'processing'
        `;
    }
}
