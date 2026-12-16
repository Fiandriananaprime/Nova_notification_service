# NovaMarket Notification Service

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white) ![Prisma 7](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white) ![Nodemailer](https://img.shields.io/badge/Nodemailer-22A7F0?logo=maildotru&logoColor=white)

Event-driven notification delivery and user notification management. Built with Node.js, TypeScript, Fastify, Prisma, PostgreSQL, RabbitMQ, Nodemailer, and provider integrations.

## Responsibilities

- Consume NovaMarket events from RabbitMQ and dispatch notifications.
- Deliver notifications through email and SMS; the schema also models push notifications.
- Store notification delivery status, timestamps, metadata, and failure details.
- List a user's notifications with pagination.
- Mark one or all notifications as read.
- Delete one or all notifications.

## Main API

The notification controller exposes user-scoped operations for:

- Listing notifications with `page` and `limit` (maximum 100).
- Marking one notification as read.
- Marking all notifications as read.
- Deleting one notification.
- Deleting all notifications.

The exact HTTP paths and methods are defined in `src/route.ts` and `src/routes/`.

## Requirements

- Node.js 22+
- npm
- PostgreSQL
- RabbitMQ
- SMTP account for email delivery
- SMS provider endpoint/API key when SMS delivery is enabled

## Local setup

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

Build and test:

```bash
npm run build
npm run test:run
npm run prisma:deploy
npm start
```

Set the port using `PORT`.

## Configuration

Configure `DATABASE_URL`, `RABBITMQ_URL`, exchange and queue names, SMTP host/port/user/password/from address, and SMS provider URL/API key. Set `SERVICE_VERSION` and `GIT_COMMIT` for service metadata. Keep provider credentials outside source control.

## Project layout

- `src/consumer/`: RabbitMQ event consumer.
- `src/service/`: notification orchestration, email, and SMS delivery.
- `src/controller/` and `src/routes/`: user-facing API.
- `src/repository/`: notification persistence.
- `prisma/`: notification schema and migrations.

## CI

GitHub Actions installs private npm dependencies, generates Prisma Client, builds the service (including copied assets), and runs Vitest. Ensure Actions has read access to the required private packages.
