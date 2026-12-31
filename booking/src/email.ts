export type EmailMessage = {
  toEmail: string;
  toName?: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  kind: string;
  relatedType?: string;
  relatedId?: string;
};

export type EmailProvider = {
  name: string;
  send(message: EmailMessage): Promise<void>;
};

export type OutboxWriter = {
  write(message: EmailMessage, provider: string, status: string): Promise<void>;
};

export function createOutboxProvider(writer: OutboxWriter): EmailProvider {
  return {
    name: "outbox",
    async send(message) {
      await writer.write(message, "outbox", "preview");
    },
  };
}

export function createResendProvider(apiKey: string, from: string, writer: OutboxWriter): EmailProvider {
  return {
    name: "resend",
    async send(message) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [message.toEmail],
          subject: message.subject,
          text: message.textBody,
          html: message.htmlBody,
        }),
      });
      if (!response.ok) {
        await writer.write(message, "resend", "failed");
        throw new Error(`Resend 寄信失敗：HTTP ${response.status}`);
      }
      await writer.write(message, "resend", "sent");
    },
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function wrapHtml(title: string, paragraphs: string[]): string {
  const body = paragraphs.map((p) => `<p>${p}</p>`).join("");
  return `<!doctype html><html lang="zh-Hant"><body style="font-family:sans-serif;line-height:1.7;color:#454545"><h1>${escapeHtml(title)}</h1>${body}<p>Postèa 香語所</p></body></html>`;
}

export function formatTaipei(iso: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
