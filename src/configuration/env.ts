import "dotenv/config";

const requiredEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
};

const smtpHost = process.env["SMTP_HOST"]?.trim() || null;
const smtpUser = process.env["SMTP_USER"]?.trim() || null;
const smtpPassword = process.env["SMTP_PASSWORD"] || null;
const smtpFrom = process.env["SMTP_FROM"]?.trim() || smtpUser;
const smtpConfigured = Boolean(smtpHost || smtpUser || smtpPassword || smtpFrom);
const smtpPort = Number(process.env["SMTP_PORT"] || 587);

if (smtpConfigured && !smtpHost) {
  throw new Error("SMTP_HOST is required when SMTP is partially configured");
}
if (smtpConfigured && !smtpFrom) {
  throw new Error("SMTP_FROM (or SMTP_USER) is required when SMTP is configured");
}
if (Boolean(smtpUser) !== Boolean(smtpPassword)) {
  throw new Error("SMTP_USER and SMTP_PASSWORD must be configured together");
}
if (smtpConfigured && (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)) {
  throw new Error("SMTP_PORT must be a valid TCP port");
}

export const env = {
  port: Number(process.env["PORT"]) || 3009,

  rabbitmq: {
    url: requiredEnv("RABBITMQ_URL"),
    exchange: requiredEnv("RABBITMQ_EXCHANGE"),
    queues: {
      email: requiredEnv("RABBITMQ_EMAIL_QUEUE"),
      phone: requiredEnv("RABBITMQ_PHONE_QUEUE"),
      push: requiredEnv("RABBITMQ_PUSH_QUEUE"),
    },
  },

  smtp: {
    enabled: smtpConfigured,
    host: smtpHost ?? "",
    user: smtpUser ?? "",
    port: smtpPort,
    password: smtpPassword ?? "",
    from: smtpFrom ?? "",
  },
};
