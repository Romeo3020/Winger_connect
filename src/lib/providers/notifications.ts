import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { getConfig } from "@/lib/config";

export interface NotificationInput {
  userId: string;
  channel: "EMAIL" | "SMS" | "IN_APP";
  templateKey: string;
  subject: string;
  body: string;
  /** OTPs are stored hashed elsewhere; never persist the raw code here. */
  metadata?: Record<string, string>;
}

export interface NotificationProvider {
  readonly name: string;
  readonly configured: boolean;
  send(notification: NotificationInput): Promise<{ providerRef: string } | null>;
}

/**
 * Local outbox provider. The message is persisted for support staff and marked
 * QUEUED, never SENT: nothing was delivered, because no SMS/email vendor has
 * been approved yet (OPEN_DECISIONS.md D-11). Replacing this with a real
 * adapter requires only implementing NotificationProvider.
 */
export const outboxProvider: NotificationProvider = {
  name: "LOCAL_OUTBOX",
  configured: false,
  async send() {
    return null;
  },
};

export function getNotificationProvider(): NotificationProvider {
  const config = getConfig();
  if (config.NOTIFICATION_PROVIDER === "LOCAL_OUTBOX") return outboxProvider;
  // No vendor integration is implemented; do not pretend otherwise.
  return outboxProvider;
}

export async function queueNotification(
  input: NotificationInput,
  db: Db = getDb(),
): Promise<{ id: string; status: string }> {
  const id = newId();
  const provider = getNotificationProvider();
  let status: "SENT" | "QUEUED" | "FAILED" = "QUEUED";
  let providerRef: string | null = null;
  let error: string | null = null;

  if (provider.configured) {
    try {
      const result = await provider.send(input);
      if (result) {
        status = "SENT";
        providerRef = result.providerRef;
      } else {
        error = "Provider accepted no message reference.";
      }
    } catch (err) {
      status = "FAILED";
      error = err instanceof Error ? err.message : "Provider error";
    }
  } else {
    error = `NOTIFICATION_PROVIDER is ${getConfig().NOTIFICATION_PROVIDER}. Stored in the local outbox for manual follow-up.`;
  }

  db.prepare(
    `INSERT INTO notifications (id, user_id, channel, template_key, subject, body, status, provider_ref, error, created_at, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.channel,
    input.templateKey,
    input.subject,
    input.body,
    status,
    providerRef,
    error,
    nowIso(),
    status === "SENT" ? nowIso() : null,
  );
  return { id, status };
}

/** Fire-and-forget is deliberately avoided: callers await and record failures. */
export async function notifySafely(
  input: NotificationInput,
  db: Db = getDb(),
): Promise<void> {
  try {
    await queueNotification(input, db);
  } catch (error) {
    console.error("notification_queue_failed", {
      template: input.templateKey,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
