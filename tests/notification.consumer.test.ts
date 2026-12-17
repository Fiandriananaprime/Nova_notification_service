import { beforeEach, describe, expect, it, vi } from "vitest";

const { channelMock } = vi.hoisted(() => ({
  channelMock: {
    prefetch: vi.fn(),
    consume: vi.fn(),
    ack: vi.fn(),
    nack: vi.fn(),
    publish: vi.fn(),
  },
}));

vi.mock("../src/configuration/rabbitmq.js", () => ({
  getRabbitChannel: vi.fn(() => channelMock),
}));
vi.mock("../src/configuration/env.js", () => ({
  env: {
    rabbitmq: {
      url: "amqp://localhost:5672",
      exchange: "novamarket.events",
      queues: { email: "notification.email", phone: "notification.phone", push: "notification.push" },
    },
    smtp: { host: "smtp.example.test", user: "test@example.test", port: 1025, password: "secret", from: "test@example.test" },
    port: 3000,
  },
}));

import { NotificationConsumer } from "../src/consumer/Notification.consumer.js";

const handlers: Record<string, (message: any) => Promise<void>> = {};

const buildConsumer = () => {
  const claimed = new Set<string>();
  const notificationService = {
    sendVerificationCode: vi.fn(async () => undefined),
    claimDeliveryEvent: vi.fn(async (key: string) => {
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    }),
    completeDeliveryEvent: vi.fn(async () => undefined),
    releaseDeliveryEvent: vi.fn(async (key: string) => { claimed.delete(key); }),
  };
  const consumer = new NotificationConsumer(notificationService as any);
  return { consumer, notificationService };
};

const message = (payload: unknown, properties: Record<string, unknown> = {}) => ({
  content: Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)),
  properties,
});

beforeEach(() => {
  for (const key of Object.keys(handlers)) delete handlers[key];
  channelMock.prefetch.mockReset().mockResolvedValue(undefined);
  channelMock.consume.mockReset().mockImplementation(async (queue: string, callback: any) => {
    handlers[queue] = callback;
    return { consumerTag: queue };
  });
  channelMock.ack.mockReset();
  channelMock.nack.mockReset();
  channelMock.publish.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("NotificationConsumer", () => {
  it("prefetches one message and starts consuming email and phone queues", async () => {
    const { consumer } = buildConsumer();
    await consumer.start();

    expect(channelMock.prefetch).toHaveBeenCalledWith(1);
    expect(channelMock.consume).toHaveBeenCalledWith("notification.email", expect.any(Function));
    expect(channelMock.consume).toHaveBeenCalledWith("notification.phone", expect.any(Function));
    expect(Object.keys(handlers).sort()).toEqual(["notification.email", "notification.phone"]);
  });

  it("acks a valid email verification event and uses the queue-specific purpose default", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-1",
        target: "user@example.test",
        code: "123456",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    });

    await handlers["notification.email"]!(msg);

    expect(notificationService.sendVerificationCode).toHaveBeenCalledWith({
      userId: "user-1",
      phoneNumber: "user@example.test",
      channel: "email",
      purpose: "email_verification",
      code: "123456",
      expiredAt: "2026-12-16T12:00:00.000Z",
    });
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it("uses the explicit purpose and phone channel defaults for phone events", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-2",
        target: "+261340000000",
        channel: "phone",
        code: "654321",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    });

    await handlers["notification.phone"]!(msg);

    expect(notificationService.sendVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "phone_verification", channel: "phone", phoneNumber: "+261340000000" }),
    );
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
  });

  it("ignores an empty delivery", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();

    await handlers["notification.email"]!(null);

    expect(notificationService.sendVerificationCode).not.toHaveBeenCalled();
    expect(channelMock.ack).not.toHaveBeenCalled();
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it("acks and ignores events of another type", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const msg = message({ type: "order.created", payload: { orderId: "o-1" } });

    await handlers["notification.email"]!(msg);

    expect(notificationService.sendVerificationCode).not.toHaveBeenCalled();
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it("acks and ignores auth events addressed to another channel", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-1",
        target: "user@example.test",
        channel: "phone",
        code: "123456",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    });

    await handlers["notification.email"]!(msg);

    expect(notificationService.sendVerificationCode).not.toHaveBeenCalled();
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
  });

  it("routes malformed or incomplete events to the dead queue and acks them", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const malformed = message("{not-json");
    await handlers["notification.email"]!(malformed);

    expect(notificationService.sendVerificationCode).not.toHaveBeenCalled();
    expect(channelMock.publish).toHaveBeenCalledWith(
      "",
      "notification.email.dead",
      malformed.content,
      expect.objectContaining({ persistent: true, headers: expect.objectContaining({ "x-dead-letter-reason": "invalid-payload" }) }),
    );
    expect(channelMock.ack).toHaveBeenCalledWith(malformed);

    channelMock.ack.mockReset();
    channelMock.publish.mockReset();
    const incomplete = message({ type: "auth.code.requested", payload: { userId: "user-1" } });
    await handlers["notification.email"]!(incomplete);
    expect(notificationService.sendVerificationCode).not.toHaveBeenCalled();
    expect(channelMock.publish).toHaveBeenCalledWith(
      "", "notification.email.dead", incomplete.content, expect.any(Object),
    );
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it("publishes transient failures to the retry queue with a counter and ack", async () => {
    const { consumer, notificationService } = buildConsumer();
    notificationService.sendVerificationCode.mockRejectedValue(new Error("SMTP down"));
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-1",
        target: "user@example.test",
        channel: "email",
        code: "123456",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    });

    await handlers["notification.email"]!(msg);

    expect(console.error).toHaveBeenCalledWith(
      "Failed to process notification event",
      expect.objectContaining({ queue: "notification.email" }),
    );
    expect(notificationService.releaseDeliveryEvent).toHaveBeenCalledOnce();
    expect(channelMock.publish).toHaveBeenCalledWith(
      "",
      "notification.email.retry",
      msg.content,
      expect.objectContaining({
        persistent: true,
        expiration: "5000",
        headers: expect.objectContaining({ "x-retry-count": "1" }),
      }),
    );
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
    expect(channelMock.nack).not.toHaveBeenCalled();
  });

  it("moves failures to the dead queue when retry count is exhausted", async () => {
    const { consumer, notificationService } = buildConsumer();
    notificationService.sendVerificationCode.mockRejectedValue(new Error("SMTP down"));
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-1",
        target: "user@example.test",
        channel: "email",
        code: "123456",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    }, { headers: { "x-retry-count": "5" } });

    await handlers["notification.email"]!(msg);

    expect(channelMock.publish).toHaveBeenCalledWith(
      "",
      "notification.email.dead",
      msg.content,
      expect.objectContaining({
        headers: expect.objectContaining({
          "x-retry-count": "5",
          "x-dead-letter-reason": "retry-exhausted",
        }),
      }),
    );
    expect(channelMock.ack).toHaveBeenCalledWith(msg);
  });

  it("acks duplicate deliveries without sending again", async () => {
    const { consumer, notificationService } = buildConsumer();
    await consumer.start();
    const msg = message({
      type: "auth.code.requested",
      payload: {
        event: "auth.code.requested",
        userId: "user-1",
        target: "user@example.test",
        channel: "email",
        code: "123456",
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    }, { messageId: "event-1" });

    await handlers["notification.email"]!(msg);
    await handlers["notification.email"]!(msg);

    expect(notificationService.sendVerificationCode).toHaveBeenCalledOnce();
    expect(notificationService.claimDeliveryEvent).toHaveBeenCalledTimes(2);
    expect(notificationService.claimDeliveryEvent.mock.calls[0]![0]).toBe("id:notification.email:event-1");
    expect(channelMock.ack).toHaveBeenCalledTimes(2);
    expect(channelMock.nack).not.toHaveBeenCalled();
  });
});
