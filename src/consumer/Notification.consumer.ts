import { createHash } from "node:crypto";
import type { ConsumeMessage } from "amqplib";
import { getRabbitChannel } from "../configuration/rabbitmq.js";
import { env } from "../configuration/env.js";
import type { AuthCodeRequestedEvent } from "../types/event.js";
import { NotificationService } from "../service/Notification.service.js";

const MAX_RETRIES = Number.isFinite(env.rabbitmq.maxRetries) ? env.rabbitmq.maxRetries : 5;
const RETRY_DELAY_MS = Number.isFinite(env.rabbitmq.retryDelayMs) ? env.rabbitmq.retryDelayMs : 5000;

type RawMessage = ConsumeMessage;

export class NotificationConsumer {
  constructor(
    private readonly notificationService: NotificationService,
  ) {}

  async start() {
    const channel = getRabbitChannel();
    await channel.prefetch(1);

    const consume = async (queue: string, queueChannel: "email" | "phone") => channel.consume(queue,
      async (message) => {
        if (!message) return;

        let event: AuthCodeRequestedEvent;
        try {
          event = parseAuthCodeEvent(message.content.toString());
        } catch (error) {
          console.error("Rejecting malformed notification event", { queue, error });
          this.publishDead(channel, queue, message, "invalid-payload");
          return;
        }

        if (event.type !== "auth.code.requested") {
          channel.ack(message);
          return;
        }

        const eventChannel = event.payload.channel ?? queueChannel;
        if (eventChannel !== queueChannel) {
          channel.ack(message);
          return;
        }

        const eventKey = deliveryEventKey(queue, message);
        let claimed = false;
        try {
          claimed = await this.notificationService.claimDeliveryEvent(eventKey);
          if (!claimed) {
            channel.ack(message);
            return;
          }

          await this.notificationService.sendVerificationCode({
            userId: event.payload.userId,
            phoneNumber: event.payload.target,
            channel: eventChannel,
            purpose: event.payload.purpose ?? (eventChannel === "email"
              ? "email_verification"
              : "phone_verification"),
            code: event.payload.code,
            expiredAt: event.payload.expiresAt,
          });
          await this.notificationService.completeDeliveryEvent(eventKey);
          channel.ack(message);
        } catch (error) {
          if (claimed) {
            try {
              await this.notificationService.releaseDeliveryEvent(eventKey);
            } catch (releaseError) {
              console.error("Failed to release notification deduplication claim", { queue, error: releaseError });
            }
          }
          console.error("Failed to process notification event", { queue, error });
          this.publishRetryOrDead(channel, queue, message);
        }
      },
    );

    await Promise.all([
      consume(env.rabbitmq.queues.email, "email"),
      consume(env.rabbitmq.queues.phone, "phone"),
    ]);
  }

  private publishRetryOrDead(
    channel: ReturnType<typeof getRabbitChannel>,
    queue: string,
    message: RawMessage,
  ) {
    const headers = (message.properties?.headers ?? {}) as Record<string, unknown>;
    const parsedCount = Number(headers["x-retry-count"] ?? 0);
    const retryCount = Number.isInteger(parsedCount) && parsedCount > 0 ? parsedCount : 0;
    if (retryCount >= MAX_RETRIES) {
      this.publishDead(channel, queue, message, "retry-exhausted", {
        ...headers,
        "x-retry-count": String(retryCount),
      });
      return;
    }
    try {
      channel.publish("", `${queue}.retry`, message.content, {
        persistent: true,
        expiration: String(RETRY_DELAY_MS),
        headers: {
          ...headers,
          "x-retry-count": String(retryCount + 1),
        },
      });
      channel.ack(message);
    } catch (publishError) {
      console.error("Failed to schedule notification retry", { queue, error: publishError });
      channel.nack(message, false, false);
    }
  }

  private publishDead(
    channel: ReturnType<typeof getRabbitChannel>,
    queue: string,
    message: RawMessage,
    reason: string,
    headers: Record<string, unknown> = (message.properties?.headers ?? {}) as Record<string, unknown>,
  ) {
    try {
      channel.publish("", `${queue}.dead`, message.content, {
        persistent: true,
        headers: { ...headers, "x-dead-letter-reason": reason },
      });
      channel.ack(message);
    } catch (publishError) {
      console.error("Failed to publish notification dead-letter message", { queue, error: publishError });
      channel.nack(message, false, false);
    }
  }
}

function deliveryEventKey(queue: string, message: RawMessage): string {
  const messageId = message.properties?.messageId;
  if (typeof messageId === "string" && messageId.trim()) {
    return `id:${queue}:${messageId.trim()}`.slice(0, 255);
  }
  const digest = createHash("sha256").update(message.content).digest("hex");
  return `body:${queue}:${digest}`;
}

const parseAuthCodeEvent = (raw: string): AuthCodeRequestedEvent => {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON notification payload");
  }
  if (typeof value !== "object" || value === null) {
    throw new Error("Invalid notification event");
  }
  const record = value as Record<string, unknown>;
  if (record["type"] !== "auth.code.requested") {
    return record as unknown as AuthCodeRequestedEvent;
  }
  const payload = record["payload"];
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Invalid auth.code.requested payload");
  }
  const data = payload as Record<string, unknown>;
  for (const field of ["userId", "target", "code", "expiresAt"]) {
    if (typeof data[field] !== "string" || String(data[field]).trim().length === 0) {
      throw new Error(`Invalid auth.code.requested payload field: ${field}`);
    }
  }
  if (data["channel"] !== undefined && data["channel"] !== "email" && data["channel"] !== "phone") {
    throw new Error("Invalid auth.code.requested channel");
  }
  if (data["channel"] === undefined) delete data["channel"];
  if (data["purpose"] === undefined) {
    delete data["purpose"];
  } else if (typeof data["purpose"] !== "string" || !data["purpose"].trim()) {
    throw new Error("Invalid auth.code.requested purpose");
  }
  return record as unknown as AuthCodeRequestedEvent;
};
