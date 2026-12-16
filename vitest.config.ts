import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["node_modules", "dist"],
    environment: "node",
    testTimeout: 15000,
    env: {
      PORT: "3000",
      RABBITMQ_URL: "amqp://localhost:5672",
      RABBITMQ_EXCHANGE: "novamarket.events",
      RABBITMQ_EMAIL_QUEUE: "notification.email",
      RABBITMQ_PHONE_QUEUE: "notification.phone",
      RABBITMQ_PUSH_QUEUE: "notification.push",
      SMTP_HOST: "smtp.example.test",
      SMTP_USER: "test@example.test",
      SMTP_PORT: "1025",
      SMTP_PASSWORD: "test-smtp-password",
      SMTP_FROM: "test@example.test",
      INTERNAL_SERVICE_TOKEN: "notification-test-internal-service-token-32-bytes",
    },
  },
});
