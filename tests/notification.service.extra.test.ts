import { describe, expect, it, vi } from "vitest";
import { NotificationService } from "../src/service/Notification.service.js";
import { RessourcesNotFoundError } from "../src/errorHandler/RessourcesNotFoundError.js";
import { verificationEmailTemplate } from "../src/templates/VerificationEmail.js";

const buildService = () => {
  const emailService = { send: vi.fn() };
  const notificationRepository = {
    create: vi.fn(),
    findByUserId: vi.fn(),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
    deleteNotification: vi.fn(),
    deleteAllNotifications: vi.fn(),
  };
  const smsService = { send: vi.fn() };
  const service = new NotificationService(
    emailService as any,
    notificationRepository as any,
    smsService as any,
  );
  return { service, emailService, notificationRepository, smsService };
};

describe("NotificationService email verification purposes", () => {
  const expected: Array<[string, string, string]> = [
    ["email_change", "Nova-Market email change verification code", "Email change verification"],
    ["reset_password", "Nova-Market password reset code", "Email verification"],
    ["admin_invitation", "NovaMarket administrator invitation", "Administrator invitation"],
    ["email_verification", "Nova-Market verification code", "Email verification"],
  ];

  it.each(expected)("uses purpose-specific subject and title for %s", async (purpose, subject, title) => {
    const { service, emailService, notificationRepository } = buildService();
    await service.sendVerificationCode({
      userId: "user-1",
      phoneNumber: "user@example.test",
      channel: "email",
      purpose: purpose as any,
      code: "112233",
      expiredAt: "2026-12-16T12:00:00.000Z",
    });

    expect(emailService.send).toHaveBeenCalledWith(
      "user@example.test",
      subject,
      expect.stringContaining("112233"),
    );
    expect(notificationRepository.create).toHaveBeenCalledWith({
      userId: "user-1",
      type: "security",
      title,
      channel: "email",
      body: "Verification email sent",
      metadata: {
        target: "user@example.test",
        purpose,
        expiresAt: "2026-12-16T12:00:00.000Z",
      },
    });
  });

  it("sends phone_change SMS with the phone change title and message", async () => {
    const { service, smsService, notificationRepository } = buildService();
    await service.sendVerificationCode({
      userId: "user-2",
      phoneNumber: "+261340000000",
      channel: "phone",
      purpose: "phone_change",
      code: "445566",
      expiredAt: "2026-12-16T12:05:00.000Z",
    });

    expect(smsService.send).toHaveBeenCalledWith(
      "+261340000000",
      "Verification code: 445566. It expires at 2026-12-16T12:05:00.000Z.",
    );
    expect(notificationRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Phone change verification", channel: "sms", body: "Verification SMS sent" }),
    );
  });

  it("does not persist a notification when email delivery fails", async () => {
    const { service, emailService, notificationRepository } = buildService();
    emailService.send.mockRejectedValue(new Error("SMTP down"));

    await expect(
      service.sendVerificationCode({
        userId: "user-1",
        phoneNumber: "user@example.test",
        channel: "email",
        purpose: "email_verification",
        code: "123456",
        expiredAt: "2026-12-16T12:00:00.000Z",
      }),
    ).rejects.toThrow("SMTP down");
    expect(notificationRepository.create).not.toHaveBeenCalled();
  });

  it("does not persist a notification when SMS delivery fails", async () => {
    const { service, smsService, notificationRepository } = buildService();
    smsService.send.mockRejectedValue(new Error("SMS provider returned HTTP 500"));

    await expect(
      service.sendVerificationCode({
        userId: "user-2",
        phoneNumber: "+261340000000",
        channel: "phone",
        purpose: "phone_verification",
        code: "123456",
        expiredAt: "2026-12-16T12:00:00.000Z",
      }),
    ).rejects.toThrow("SMS provider returned HTTP 500");
    expect(notificationRepository.create).not.toHaveBeenCalled();
  });
});

describe("NotificationService notification inbox", () => {
  it("maps repository records and computes pagination metadata", async () => {
    const { service, notificationRepository } = buildService();
    notificationRepository.findByUserId.mockResolvedValue({
      notifications: [
        {
          id: "n-1",
          type: "security",
          title: "Email verification",
          body: "Verification email sent",
          metadata: { purpose: "email_verification" },
          status: "read",
          createdAt: new Date("2026-12-01T10:00:00.000Z"),
        },
        {
          id: "n-2",
          type: "order",
          title: "Order placed",
          body: "Your order was placed",
          metadata: {},
          status: "unread",
          createdAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
      total: 41,
    });

    const result = await service.getUserNotifications("user-1", 2, 20);

    expect(notificationRepository.findByUserId).toHaveBeenCalledWith("user-1", 2, 20);
    expect(result).toEqual({
      data: [
        {
          id: "n-1",
          type: "security",
          title: "Email verification",
          message: "Verification email sent",
          data: { purpose: "email_verification" },
          read: true,
          createdAt: new Date("2026-12-01T10:00:00.000Z"),
        },
        {
          id: "n-2",
          type: "order",
          title: "Order placed",
          message: "Your order was placed",
          data: {},
          read: false,
          createdAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
      meta: { page: 2, limit: 20, total: 41, totalPages: 3 },
    });
  });

  it("returns zero total pages for an empty inbox", async () => {
    const { service, notificationRepository } = buildService();
    notificationRepository.findByUserId.mockResolvedValue({ notifications: [], total: 0 });

    const result = await service.getUserNotifications("user-1", 1, 20);

    expect(result.data).toEqual([]);
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it("marks one notification as read and throws when it does not belong to the user", async () => {
    const { service, notificationRepository } = buildService();
    notificationRepository.markAsRead.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(service.markNotificationAsRead("user-1", "n-1")).resolves.toBeUndefined();
    expect(notificationRepository.markAsRead).toHaveBeenCalledWith("user-1", "n-1");

    await expect(service.markNotificationAsRead("user-1", "n-2")).rejects.toBeInstanceOf(RessourcesNotFoundError);
  });

  it("marks all notifications as read", async () => {
    const { service, notificationRepository } = buildService();
    const updateResult = { count: 5 };
    notificationRepository.markAllAsRead.mockResolvedValue(updateResult);

    await expect(service.markAllNotificationsAsRead("user-1")).resolves.toBe(updateResult);
    expect(notificationRepository.markAllAsRead).toHaveBeenCalledWith("user-1");
  });

  it("deletes one notification and throws when it does not belong to the user", async () => {
    const { service, notificationRepository } = buildService();
    notificationRepository.deleteNotification.mockResolvedValueOnce({ id: "n-1" }).mockResolvedValueOnce(null);

    await expect(service.deleteNotification("user-1", "n-1")).resolves.toBeUndefined();
    expect(notificationRepository.deleteNotification).toHaveBeenCalledWith("user-1", "n-1");

    await expect(service.deleteNotification("user-1", "n-2")).rejects.toMatchObject({
      code: "RESSOURCES_NOT_FOUND",
      statusCode: 404,
      message: "Notification not found",
    });
  });

  it("deletes all notifications for a user", async () => {
    const { service, notificationRepository } = buildService();
    const deleteResult = { count: 3 };
    notificationRepository.deleteAllNotifications.mockResolvedValue(deleteResult);

    await expect(service.deleteAllNotifications("user-1")).resolves.toBe(deleteResult);
    expect(notificationRepository.deleteAllNotifications).toHaveBeenCalledWith("user-1");
  });
});

describe("verificationEmailTemplate", () => {
  it("includes the verification code and purpose specific copy", () => {
    const html = verificationEmailTemplate("998877", "2026-12-16T12:00:00.000Z", "sudo");

    expect(html).toContain("998877");
    expect(html).toContain("Confirm this security action");
    expect(html).toContain("Enter the code below to confirm this sensitive action on your NovaMarket account.");
  });

  it("uses the default email verification copy", () => {
    const html = verificationEmailTemplate("123456", "2026-12-16T12:00:00.000Z");

    expect(html).toContain("Verify your email");
    expect(html).toContain("Enter the verification code below to confirm your email address and continue with NovaMarket.");
  });
});
