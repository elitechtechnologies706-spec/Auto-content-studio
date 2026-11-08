import { writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

export type SavedGeneration = {
  id: string;
  workspaceId: string;
  topic: string;
  caption: string;
  thumbnailUrl: string;
  createdAt: string;
};

export function ensureDevFoundationSchema(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS dev_generations (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      topic TEXT NOT NULL,
      caption TEXT NOT NULL,
      thumbnail_url TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'placeholder',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_schedules (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      post_id TEXT NOT NULL UNIQUE REFERENCES dev_posts(id) ON DELETE CASCADE,
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_analytics (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      event_type TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

export function saveGeneration(
  database: DatabaseSync,
  historyPath: string,
  generation: SavedGeneration,
): void {
  database.prepare(`
    INSERT INTO dev_generations (
      id, workspace_id, topic, caption, thumbnail_url, mode, created_at
    ) VALUES (?, ?, ?, ?, ?, 'placeholder', ?)
  `).run(
    generation.id,
    generation.workspaceId,
    generation.topic,
    generation.caption,
    generation.thumbnailUrl,
    generation.createdAt,
  );
  database.prepare(`
    INSERT INTO dev_analytics (id, workspace_id, event_type, reference_id, created_at)
    VALUES (?, ?, 'generation', ?, ?)
  `).run(`generation:${generation.id}`, generation.workspaceId, generation.id, generation.createdAt);

  const history = database.prepare(`
    SELECT id, workspace_id AS workspaceId, topic, caption, thumbnail_url AS thumbnailUrl,
      created_at AS createdAt
    FROM dev_generations ORDER BY created_at DESC LIMIT 500
  `).all() as SavedGeneration[];
  writeFileSync(historyPath, `${JSON.stringify(history, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

export function recordSchedule(
  database: DatabaseSync,
  input: { id: string; workspaceId: string; postId: string; scheduledAt: string; status: string; createdAt: string },
): void {
  database.prepare(`
    INSERT INTO dev_schedules (id, workspace_id, post_id, scheduled_at, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(input.id, input.workspaceId, input.postId, input.scheduledAt, input.status, input.createdAt);
}
