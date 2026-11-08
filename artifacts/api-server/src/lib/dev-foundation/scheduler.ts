import type { DatabaseSync } from "node:sqlite";
import { retry } from "./utils";

export async function processDueSchedules(
  database: DatabaseSync,
  now = new Date().toISOString(),
): Promise<number> {
  const due = database.prepare(`
    SELECT id, workspace_id AS workspaceId, generation_id AS generationId, topic, attempts
    FROM dev_content_schedules
    WHERE status = 'scheduled' AND scheduled_at <= ?
    ORDER BY scheduled_at ASC LIMIT 100
  `).all(now) as Array<{
    id: string; workspaceId: string; generationId: string | null; topic: string; attempts: number;
  }>;
  let processed = 0;
  for (const item of due) {
    try {
      await retry(async () => {
        database.prepare(`
          UPDATE dev_content_schedules
          SET status = 'preview_only', attempts = attempts + 1
          WHERE id = ? AND status = 'scheduled'
        `).run(item.id);
      }, 2, 50);
      database.prepare(`
        INSERT INTO dev_analytics (id, workspace_id, event_type, reference_id, created_at)
        VALUES (?, ?, 'schedule_preview', ?, ?)
      `).run(`schedule-preview:${item.id}`, item.workspaceId, item.id, now);
      processed += 1;
    } catch {
      // Keep due work queued; error details are not returned or logged.
    }
  }
  return processed;
}

let scheduleTimer: ReturnType<typeof setInterval> | undefined;

export function startDevScheduler(loadDatabase: () => Promise<DatabaseSync>): void {
  if (scheduleTimer) return;
  scheduleTimer = setInterval(() => {
    void loadDatabase().then((database) => processDueSchedules(database)).catch(() => undefined);
  }, 5 * 60 * 1000);
  scheduleTimer.unref?.();
}
