# NovaMarket Notification Service

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white) ![Prisma 7](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white) ![Nodemailer](https://img.shields.io/badge/Nodemailer-22A7F0?logo=maildotru&logoColor=white)

Event-driven notification delivery and user notification management. Built with Node.js, TypeScript, Fastify, Prisma, PostgreSQL, RabbitMQ, Nodemailer, and provider integrations.

## Core responsibilities

- Consume NovaMarket events from RabbitMQ and dispatch notifications.
- Deliver notifications through email and SMS; the schema also models push notifications.
- Store notification delivery status, timestamps, metadata, and failure details.
- List a user's notifications with pagination.
- Mark one or all notifications as read.
- Delete one or all notifications.

## Additional backend features

- Authenticated service-to-service routes and internal service-token middleware.
- Typed event contracts for notification-triggering events.
- Verification SMS transport through a configured HTTP webhook.
- Email verification templates and notification delivery orchestration.
- Internal boundary regression tests.

## Main API areas

User-scoped notification listing, mark-as-read, bulk read, and deletion operations. Exact paths and methods are defined in `src/route.ts` and `src/routes/`.

## Requirements

- Node.js 22+, npm, PostgreSQL, RabbitMQ, and an SMS provider endpoint/API key when SMS delivery is enabled. SMTP is optional.

## Local setup

```bash
npm ci
cp .env.example .env
npx prisma generate
npm run dev
```

## Build and test

```bash
npm run build
npm run test:run
npx prisma db push
npm start
```

## Configuration

Configure `DATABASE_URL`, `RABBITMQ_URL`, exchange and queue names, `SMS_WEBHOOK_URL`, and any provider credentials. SMTP is optional: when it is absent or cannot be verified, the service still starts and processes SMS while leaving the email queue unconsumed. Configure `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM` (plus `SMTP_USER` and `SMTP_PASSWORD` when authentication is required) to enable email. The SMS webhook accepts a JSON payload containing `target` and `message`; delivery fails when it is not configured or returns a non-2xx response. Keep all provider credentials outside source control.

## Project layout

- `src/consumer/`: RabbitMQ event consumer.
- `src/service/`: notification orchestration and provider delivery.
- `src/controller/` and `src/routes/`: user-facing API.
- `src/repository/`: notification persistence.
- `prisma/`: notification schema and migrations.

## CI

GitHub Actions installs private npm dependencies, generates Prisma Client, builds the service, and runs Vitest. Actions needs read access to the private NovaMarket packages.

## Shared contracts

- `@Fiandriananaprime/nova_api_type` is pinned to exact version `2.0.1` for shared API types.
- Verify with `npm test -- --run` and `npm run build`.
