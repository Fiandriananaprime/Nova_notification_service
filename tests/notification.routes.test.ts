import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routes } from "../src/route.js";
import { internalServiceAuth } from "../src/middleware/internalServiceAuth.js";
import { userContext } from "../src/middleware/userContext.js";
import { AppError } from "../src/errorHandler/AppError.js";
import { UnauthorizedError } from "../src/errorHandler/UnauthorizedError.js";

const TOKEN = "notification-test-internal-service-token-32-bytes";

const serviceStub = () => ({
  getUserNotifications: vi.fn(async () => ({
    data: [{ id: "n-1", title: "Hello" }],
    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })),
  markNotificationAsRead: vi.fn(async () => undefined),
  markAllNotificationsAsRead: vi.fn(async () => undefined),
  deleteNotification: vi.fn(async () => undefined),
  deleteAllNotifications: vi.fn(async () => undefined),
});

async function buildApp(service: ReturnType<typeof serviceStub>) {
  const app = Fastify();
  app.addHook("onRequest", internalServiceAuth);
  app.addHook("preHandler", userContext);
  app.setErrorHandler((error: any, _request, reply) => {
    if (error?.validation) {
      return reply.code(400).send({ error: { code: "VALIDATION_ERROR" } });
    }
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    return reply.code(500).send({ error: { code: "INTERNAL_SERVER_ERROR" } });
  });
  routes(app, service as any);
  await app.ready();
  return app;
}

const authHeaders = (userId = "user-1") => ({
  "x-internal-service-token": TOKEN,
  "x-user-id": userId,
});

afterEach(() => {
  process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
});

describe("Notification service endpoint contract", () => {
  it("registers the documented account notification endpoints", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const app = await buildApp(serviceStub());
    const expected: Array<[string, string]> = [
      ["GET", "/api/account/notifications"],
      ["PATCH", "/api/account/notifications"],
      ["PATCH", "/api/account/notifications/:notificationId"],
      ["DELETE", "/api/account/notifications/:notificationId"],
    ];
    for (const [method, url] of expected) {
      expect(app.hasRoute({ method: method as any, url }), `${method} ${url}`).toBe(true);
    }
    await app.close();
  });

  it("requires the internal gateway token and an authenticated user", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const service = serviceStub();
    const app = await buildApp(service);

    const noToken = await app.inject({ method: "GET", url: "/api/account/notifications" });
    expect(noToken.statusCode).toBe(401);
    expect(service.getUserNotifications).not.toHaveBeenCalled();

    const noUser = await app.inject({
      method: "GET",
      url: "/api/account/notifications",
      headers: { "x-internal-service-token": TOKEN },
    });
    expect(noUser.statusCode).toBe(401);
    expect(noUser.json()).toEqual({ error: { code: "UNAUTHORIZED", message: "User not authenticated" } });
    expect(service.getUserNotifications).not.toHaveBeenCalled();
    await app.close();
  });

  it("lists notifications with pagination defaults and validates query values", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const service = serviceStub();
    const app = await buildApp(service);

    const ok = await app.inject({ method: "GET", url: "/api/account/notifications", headers: authHeaders() });
    expect(ok.statusCode).toBe(200);
    expect(service.getUserNotifications).toHaveBeenCalledWith("user-1", 1, 20);

    const custom = await app.inject({
      method: "GET",
      url: "/api/account/notifications?page=2&limit=5",
      headers: authHeaders(),
    });
    expect(custom.statusCode).toBe(200);
    expect(service.getUserNotifications).toHaveBeenLastCalledWith("user-1", 2, 5);

    const badPage = await app.inject({
      method: "GET",
      url: "/api/account/notifications?page=0",
      headers: authHeaders(),
    });
    expect(badPage.statusCode).toBe(400);
    expect(badPage.json().error.code).toBe("VALIDATION_ERROR");

    const badLimit = await app.inject({
      method: "GET",
      url: "/api/account/notifications?limit=101",
      headers: authHeaders(),
    });
    expect(badLimit.statusCode).toBe(400);

    const fractional = await app.inject({
      method: "GET",
      url: "/api/account/notifications?limit=2.5",
      headers: authHeaders(),
    });
    expect(fractional.statusCode).toBe(400);
    expect(service.getUserNotifications).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it("marks one notification and all notifications as read", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const service = serviceStub();
    const app = await buildApp(service);

    const one = await app.inject({
      method: "PATCH",
      url: "/api/account/notifications/n-1",
      headers: authHeaders(),
    });
    expect(one.statusCode).toBe(204);
    expect(service.markNotificationAsRead).toHaveBeenCalledWith("user-1", "n-1");

    const all = await app.inject({
      method: "PATCH",
      url: "/api/account/notifications",
      headers: authHeaders(),
    });
    expect(all.statusCode).toBe(204);
    expect(service.markAllNotificationsAsRead).toHaveBeenCalledWith("user-1");
    await app.close();
  });

  it("deletes one notification and maps missing resources to 404", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const service = serviceStub();
    service.deleteNotification.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
      new AppError("RESSOURCES_NOT_FOUND", 404, "Notification not found"),
    );
    const app = await buildApp(service);

    const ok = await app.inject({
      method: "DELETE",
      url: "/api/account/notifications/n-1",
      headers: authHeaders(),
    });
    expect(ok.statusCode).toBe(204);
    expect(service.deleteNotification).toHaveBeenCalledWith("user-1", "n-1");

    const missing = await app.inject({
      method: "DELETE",
      url: "/api/account/notifications/missing",
      headers: authHeaders(),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      error: { code: "RESSOURCES_NOT_FOUND", message: "Notification not found" },
    });
    await app.close();
  });

  it("maps unexpected service failures to a generic 500 response", async () => {
    process.env["INTERNAL_SERVICE_TOKEN"] = TOKEN;
    const service = serviceStub();
    service.getUserNotifications.mockRejectedValue(new Error("database offline"));
    const app = await buildApp(service);

    const response = await app.inject({
      method: "GET",
      url: "/api/account/notifications",
      headers: authHeaders(),
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: "INTERNAL_SERVER_ERROR" } });
    await app.close();
  });

  it("exposes UnauthorizedError status for direct controller callers", () => {
    const error = new UnauthorizedError();
    expect(error.statusCode).toBe(401);
    expect(error.code).toBe("UNAUTHORIZED");
  });
});
