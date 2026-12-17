import nodemailer from "nodemailer";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../configuration/env.js";

export class EmailService {
  private readonly transporter;
  private readonly logoPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../templates/NovaSign.png",
  );

  constructor() {
    this.transporter = env.smtp.enabled
      ? nodemailer.createTransport({
          host: env.smtp.host,
          port: env.smtp.port,
          secure: env.smtp.port === 465,
          auth: env.smtp.user && env.smtp.password
            ? { user: env.smtp.user, pass: env.smtp.password }
            : undefined,
        })
      : null;
  }

  async send(to: string, subject: string, html: string) {
    if (!this.transporter || !env.smtp.from) {
      throw new Error("SMTP is not configured; email delivery is disabled");
    }

    await this.transporter.sendMail({
      from: env.smtp.from,
      to,
      subject,
      html,
      attachments: [
        {
          filename: "NovaSign.png",
          path: this.logoPath,
          cid: "novamarket-logo",
          contentDisposition: "inline",
        },
      ],
    });
  }

  async verifyConnection(): Promise<boolean> {
    if (!this.transporter) {
      console.info("SMTP is not configured; email queue will remain idle");
      return false;
    }

    try {
      await this.transporter.verify();
      console.info("SMTP connection verified", {
        host: env.smtp.host,
        port: env.smtp.port,
      });
      return true;
    } catch (error) {
      console.error("SMTP connection verification failed; email queue will remain idle", {
        host: env.smtp.host,
        port: env.smtp.port,
        error,
      });
      return false;
    }
  }
}
