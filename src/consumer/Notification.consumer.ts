import {getRabbitChannel} from "../configuration/rabbitmq.js";
import { env } from "../configuration/env.js";
import type { AuthCodeRequestedEvent } from "../types/event.js";
import { NotificationService } from "../service/Notification.service.js";

export class NotificationConsumer {
  constructor(
    private readonly notificationService: NotificationService,
  ) {}

  async start(options: { emailEnabled?: boolean } = {}) {
    const channel = getRabbitChannel();
    await channel.prefetch(1);

    const consume = async (queue: string, queueChannel: "email" | "phone") => channel.consume(queue,
      async (message) => {
        if (!message) return;

        try {
          const event =
            JSON.parse(
              message.content.toString(),
            ) as AuthCodeRequestedEvent;

          if (
            event.type !==
            "auth.code.requested"
          ) {
            channel.ack(message);
            return;
          }

          const eventChannel = event.payload.channel ?? queueChannel;
          if (eventChannel !== queueChannel) {
            channel.ack(message);
            return;
          }

          await this.notificationService.sendVerificationCode({
                userId: event.payload.userId,
                phoneNumber:event.payload.target,
                channel:eventChannel,
                purpose:event.payload.purpose ?? (eventChannel === "email"
                  ? "email_verification"
                  : "phone_verification"),
                code:event.payload.code,
                expiredAt:event.payload.expiresAt
          });

          channel.ack(message);

        } catch (error) {
          console.error("Failed to process notification event", {
            queue,
            error,
          });
          channel.nack(
            message,
            false,
            false,
          );
        }
      },
    );

    // Always consume SMS. Leave email messages queued until SMTP is configured
    // and verified, rather than dropping them or preventing the API from starting.
    await consume(env.rabbitmq.queues.phone, "phone");
    if (options.emailEnabled ?? true) {
      await consume(env.rabbitmq.queues.email, "email");
    } else {
      console.info("SMTP unavailable; email queue consumer is not started");
    }
  }
}
