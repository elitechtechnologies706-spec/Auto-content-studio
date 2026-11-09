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

  // The DEV business workflow is a local preview only. It never calls a
  // social platform API; approval and scheduled dates only advance sandbox
  // records so the complete review loop can be tested safely.
  try {
    const dueApprovals = database.prepare(`
      SELECT r.post_id AS postId, r.workspace_id AS workspaceId
      FROM dev_post_reviews r
      JOIN dev_workspace_automation a ON a.workspace_id = r.workspace_id
      WHERE r.review_status = 'pending' AND r.auto_approve_at IS NOT NULL
        AND r.auto_approve_at <= ? AND a.autopilot_enabled = 1
    `).all(now) as Array<{ postId: string; workspaceId: string }>;
    for (const item of dueApprovals) {
      database.prepare(`
        UPDATE dev_post_reviews SET review_status = 'approved', reviewed_at = ?, auto_approve_at = NULL
        WHERE post_id = ? AND review_status = 'pending'
      `).run(now, item.postId);
      database.prepare(`
        INSERT INTO dev_workflow_events (id, workspace_id, post_id, event_type, detail, created_at)
        VALUES (?, ?, ?, 'auto_approved', 'Approved by the enabled two-hour local autopilot preview.', ?)
      `).run(`workflow-auto-approve:${item.postId}`, item.workspaceId, item.postId, now);
    }
  } catch {
    // Keep the older local content scheduler usable if workflow tables are absent.
  }

  try {
    const dueApprovedPosts = database.prepare(`
      SELECT p.id, p.workspace_id AS workspaceId
      FROM dev_posts p
      JOIN dev_post_reviews r ON r.post_id = p.id
      WHERE p.status = 'scheduled' AND p.scheduled_at <= ? AND r.review_status = 'approved'
      ORDER BY p.scheduled_at ASC LIMIT 100
    `).all(now) as Array<{ id: string; workspaceId: string }>;
    for (const item of dueApprovedPosts) {
      const updated = database.prepare(`
        UPDATE dev_posts SET status = 'posted'
        WHERE id = ? AND status = 'scheduled'
      `).run(item.id);
      if (Number(updated.changes) > 0) {
        database.prepare(`
          INSERT INTO dev_workflow_events (id, workspace_id, post_id, event_type, detail, created_at)
          VALUES (?, ?, ?, 'local_publish_preview', 'Scheduled item advanced to a local preview; no platform API was called.', ?)
        `).run(`workflow-local-post:${item.id}`, item.workspaceId, item.id, now);
        processed += 1;
      }
    }
  } catch {
    // This scheduler can also serve databases created before the workflow loop.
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
