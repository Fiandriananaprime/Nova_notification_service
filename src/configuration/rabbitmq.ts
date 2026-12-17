import amqp, {
  type Channel,
  type ChannelModel,
} from "amqplib";

import { env } from "./env.js";

let connection: ChannelModel;
let channel: Channel;

export async function connectRabbitMQ() {
  connection = await amqp.connect(env.rabbitmq.url);

  channel = await connection.createChannel();

  connection.on("error", (error) => {
    console.error("RabbitMQ connection error", error);
  });
  connection.on("close", () => {
    console.error("RabbitMQ connection closed; notification consumer is disconnected");
  });

  const deadLetterExchange = `${env.rabbitmq.exchange}.dlx`;
  await channel.assertExchange(
    env.rabbitmq.exchange,
    "topic",
    {
      durable: true,
    },
  );
  await channel.assertExchange(deadLetterExchange, "direct", {
    durable: true,
  });

  for (const queue of [
    env.rabbitmq.queues.email,
    env.rabbitmq.queues.phone,
    env.rabbitmq.queues.push,
  ]) {
    // Retrying messages expire in the retry queue, then dead-letter back to
    // the main queue through RabbitMQ's default exchange.
    await channel.assertQueue(`${queue}.retry`, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": "",
        "x-dead-letter-routing-key": queue,
      },
    });
    await channel.assertQueue(`${queue}.dead`, {
      durable: true,
    });
    await channel.bindQueue(
      `${queue}.dead`,
      deadLetterExchange,
      `${queue}.dead`,
    );
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": deadLetterExchange,
        "x-dead-letter-routing-key": `${queue}.dead`,
      },
    });
  }

  await channel.bindQueue(
    env.rabbitmq.queues.email,
    env.rabbitmq.exchange,
    "auth.code.requested",
  );

  await channel.bindQueue(
    env.rabbitmq.queues.email,
    env.rabbitmq.exchange,
    "order.created",
  );

  await channel.bindQueue(
    env.rabbitmq.queues.phone,
    env.rabbitmq.exchange,
    "auth.code.requested",
  );

  await channel.bindQueue(
    env.rabbitmq.queues.phone,
    env.rabbitmq.exchange,
    "delivery.updated",
  );

  await channel.bindQueue(
    env.rabbitmq.queues.push,
    env.rabbitmq.exchange,
    "order.created",
  );

  await channel.bindQueue(
    env.rabbitmq.queues.push,
    env.rabbitmq.exchange,
    "delivery.updated",
  );

  console.log("RabbitMQ connected");
}

export function getRabbitChannel() {
  if (!channel) {
    throw new Error("RabbitMQ channel not initialized");
  }

  return channel;
}