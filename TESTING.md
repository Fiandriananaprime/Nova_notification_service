# TESTING — Nova_notification_service

## Stack and scope
- TypeScript / Fastify 5 / Prisma / RabbitMQ / SMTP / SMS, Vitest 5.
- Tests cover verification code delivery (email/SMS), notification inbox service, controller validation, account notification routes, RabbitMQ consumer routing/ack/nack, email transport, SMS normalization/error handling, notification repository queries, and internal service auth.
- Verified on 2026-12-16: `npx vitest run` -> **7 files, 50 tests passed**; `npm run build` passes.

## Commands
```bash
npm ci
npx vitest run
npm run build
```

## Test inventory
| File | Coverage |
| --- | --- |
| `tests/notification.service.test.ts` (existing) | Baseline sudo/email and phone verification code tests. |
| `tests/notification.service.extra.test.ts` (new) | All email purpose subject/title mappings, phone_change, delivery failure propagation, inbox mapping/pagination, mark-read/delete success and 404, templates. |
| `tests/notification.routes.test.ts` (new) | Route registration, internal token + user context auth, pagination validation, mark read/all, delete success/404, unexpected 500 mapping. |
| `tests/notification.consumer.test.ts` (new) | Queue prefetch/consume wiring, email/phone default purpose, ignored event/channel/empty deliveries, malformed JSON and delivery failure nack behavior. |
| `tests/email-repository-sms.test.ts` (new) | Email transport configuration/attachment/verification failure handling; SMS normalization and configuration/provider errors; Prisma notification repository create/find/update/delete queries. |
| `tests/sms.service.test.ts` (existing) | Baseline provider HTTP payload test. |
| `tests/internal-service-auth.test.ts` (existing) | Internal token enforcement and public health probe. |

## Endpoint map covered
- `GET /api/account/notifications` (default and explicit pagination, page/limit validation).
- `PATCH /api/account/notifications` (mark all read).
- `PATCH /api/account/notifications/:notificationId` (mark one read).
- `DELETE /api/account/notifications/:notificationId` (delete one, 404 mapping).
- All routes require `INTERNAL_SERVICE_TOKEN` via global `onRequest` hook and an authenticated `x-user-id` handled by `NotificationController`; `/health` remains public.
- Note: `deleteAllNotifications` exists in service/controller but no HTTP DELETE-all route is registered in `src/route.ts`; this was not changed.

## Environment and test configuration
- `vitest.config.ts` sets non-production test values for required runtime env vars (`RABBITMQ_*`, `SMTP_*`, `INTERNAL_SERVICE_TOKEN`, `PORT`) and excludes `dist`.
- Consumer tests mock RabbitMQ/env modules and exercise captured queue callbacks with synthetic messages.
- Tests restore stubbed envs/globals and console spies.

## Mocks and isolation
- `nodemailer`, Prisma (`src/database/prisma.js`), RabbitMQ channel, and `fetch` are mocked.
- Route tests use real Fastify routes, `userContext`, internal auth middleware, and error handler with stub service.
- No live SMTP, SMS provider, RabbitMQ, or database connection is opened.

## Known gaps and limitations
- No live email/SMS provider, RabbitMQ broker, or PostgreSQL integration tests.
- Consumer retry/dead-letter topology is not exercised beyond `nack(false, false)`.
- Templates are asserted for key copy/code presence, not pixel/HTML rendering.
- UI is out of scope.

## Coverage method
- No enforced threshold; `npx vitest run --coverage` after adding the coverage provider package.
