import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { transporterMock, prismaMock } = vi.hoisted(() => ({
  transporterMock: {
    sendMail: vi.fn(),
    verify: vi.fn(),
  },
  prismaMock: {
    notification: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: vi.fn(() => transporterMock) },
}));
vi.mock("../src/database/prisma.js", () => ({ prisma: prismaMock }));

import nodemailer from "nodemailer";
import { EmailService } from "../src/service/Email.service.js";
import { SmsService } from "../src/service/Sms.service.js";
import { NotificationRepository } from "../src/repository/notification.repository.js";

beforeEach(() => {
  transporterMock.sendMail.mockReset().mockResolvedValue({ messageId: "msg-1" });
  transporterMock.verify.mockReset().mockResolvedValue(true);
  for (const fn of Object.values(prismaMock.notification)) fn.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EmailService", () => {
  it("creates the SMTP transport from the configured environment", () => {
    new EmailService();
    expect(nodemailer.createTransport).toHaveBeenCalledWith({
      host: "smtp.example.test",
      port: 1025,
      secure: false,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: { user: "test@example.test", pass: "test-smtp-password" },
    });
  });

  it("sends email with the inline NovaMarket logo attachment", async () => {
    const service = new EmailService();
    await service.send("user@example.test", "Subject", "<p>Hello</p>");

    expect(transporterMock.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "test@example.test",
        to: "user@example.test",
        subject: "Subject",
        html: "<p>Hello</p>",
        attachments: [
          expect.objectContaining({
            filename: "NovaSign.png",
            cid: "novamarket-logo",
            contentDisposition: "inline",
            path: expect.stringMatching(/templates[\\/]NovaSign\.png$/),
          }),
        ],
      }),
    );
  });

  it("verifies the SMTP connection and swallows verification failures", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const service = new EmailService();

    await service.verifyConnection();
    expect(transporterMock.verify).toHaveBeenCalledTimes(1);

    transporterMock.verify.mockRejectedValueOnce(new Error("connection refused"));
    await expect(service.verifyConnection()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(
      "SMTP connection verification failed",
      expect.objectContaining({ host: "smtp.example.test", user: "te***@example.test" }),
    );
  });

});

describe("SmsService validation and normalization", () => {
  it("normalizes local Malagasy phone numbers and sends JSON payloads", async () => {
    vi.stubEnv("SMS_WEBHOOK_URL", "http://localhost:4010/sms");
    vi.stubEnv("MOCK_PROVIDER_API_KEY", "test-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const service = new SmsService();

    await service.send("034 12 345 67", "Hello");
    await service.send("341234567", "Hello");
    await service.send("261341234567", "Hello");

    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(bodies.map((body) => body.phoneNumber)).toEqual([
      "+261341234567",
      "+261341234567",
      "+261341234567",
    ]);
  });

  it("keeps international numbers unchanged", async () => {
    vi.stubEnv("SMS_WEBHOOK_URL", "http://localhost:4010/sms");
    vi.stubEnv("MOCK_PROVIDER_API_KEY", "test-key");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await new SmsService().send("+33612345678", "Hello");

    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).phoneNumber).toBe("+33612345678");
  });

  it("fails when SMS transport is not configured", async () => {
    vi.stubEnv("SMS_WEBHOOK_URL", "");
    await expect(new SmsService().send("+261341234567", "Hello")).rejects.toThrow(
      "SMS transport is not configured",
    );
  });

  it("fails when the mock provider API key is not configured", async () => {
    vi.stubEnv("SMS_WEBHOOK_URL", "http://localhost:4010/sms");
    vi.stubEnv("MOCK_PROVIDER_API_KEY", "");
    await expect(new SmsService().send("+261341234567", "Hello")).rejects.toThrow(
      "Mock provider API key is not configured",
    );
  });

  it("fails when the provider rejects the request", async () => {
    vi.stubEnv("SMS_WEBHOOK_URL", "http://localhost:4010/sms");
    vi.stubEnv("MOCK_PROVIDER_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

    await expect(new SmsService().send("+261341234567", "Hello")).rejects.toThrow(
      "SMS provider returned HTTP 503",
    );
  });
});

describe("NotificationRepository", () => {
  it("creates notifications", async () => {
    prismaMock.notification.create.mockResolvedValue({ id: "n-1" });
    const repository = new NotificationRepository();
    const data = {
      userId: "user-1",
      type: "security",
      channel: "email" as const,
      title: "Verification",
      body: "Sent",
      metadata: { purpose: "email_verification" },
    };

    await repository.create(data);
    expect(prismaMock.notification.create).toHaveBeenCalledWith({ data });
  });

  it("queries notifications with deterministic order and pagination", async () => {
    const notifications = [{ id: "n-1" }];
    prismaMock.notification.findMany.mockResolvedValue(notifications);
    prismaMock.notification.count.mockResolvedValue(12);
    const repository = new NotificationRepository();

    const result = await repository.findByUserId("user-1", 3, 5);

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: 10,
      take: 5,
    });
    expect(prismaMock.notification.count).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(result).toEqual({ notifications, total: 12 });
  });

  it("marks a notification as read only for its owner", async () => {
    prismaMock.notification.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const repository = new NotificationRepository();

    await expect(repository.markAsRead("user-1", "n-1")).resolves.toBe(true);
    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { id: "n-1", userId: "user-1" },
      data: { status: "read", readAt: expect.any(Date) },
    });
    await expect(repository.markAsRead("user-2", "n-1")).resolves.toBe(false);
  });

  it("marks all unread notifications for a user as read", async () => {
    prismaMock.notification.updateMany.mockResolvedValue({ count: 4 });
    const repository = new NotificationRepository();

    const result = await repository.markAllAsRead("user-1");

    expect(prismaMock.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", status: { not: "read" } },
      data: { status: "read", readAt: expect.any(Date) },
    });
    expect(result).toEqual({ count: 4 });
  });

  it("deletes a single notification scoped to its owner and deletes all user notifications", async () => {
    prismaMock.notification.delete.mockResolvedValue({ id: "n-1" });
    prismaMock.notification.deleteMany.mockResolvedValue({ count: 2 });
    const repository = new NotificationRepository();

    await expect(repository.deleteNotification("user-1", "n-1")).resolves.toEqual({ id: "n-1" });
    expect(prismaMock.notification.delete).toHaveBeenCalledWith({ where: { id: "n-1", userId: "user-1" } });

    await expect(repository.deleteAllNotifications("user-1")).resolves.toEqual({ count: 2 });
    expect(prismaMock.notification.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  });
});
