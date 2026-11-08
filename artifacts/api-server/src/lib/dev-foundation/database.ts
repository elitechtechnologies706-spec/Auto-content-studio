import { writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

export type SavedGeneration = {
  id: string;
  workspaceId: string;
  topic: string;
  caption: string;
  thumbnailUrl: string;
  providerUsed: string;
  createdAt: string;
  result: Record<string, unknown>;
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
    CREATE TABLE IF NOT EXISTS dev_content_schedules (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      generation_id TEXT,
      topic TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('scheduled', 'preview_only', 'cancelled')),
      content_json TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  const generationColumns = new Set(
    (database.prepare("PRAGMA table_info(dev_generations)").all() as Array<{ name: string }>).map((column) => column.name),
  );
  if (!generationColumns.has("result_json")) {
    database.exec("ALTER TABLE dev_generations ADD COLUMN result_json TEXT NOT NULL DEFAULT '{}'");
  }
}

export function saveGeneration(
  database: DatabaseSync,
  historyPath: string,
  generation: SavedGeneration,
): void {
  database.prepare(`
    INSERT INTO dev_generations (
      id, workspace_id, topic, caption, thumbnail_url, mode, created_at, result_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generation.id,
    generation.workspaceId,
    generation.topic,
    generation.caption,
    generation.thumbnailUrl,
    generation.providerUsed,
    generation.createdAt,
    JSON.stringify(generation.result),
  );
  database.prepare(`
    INSERT INTO dev_analytics (id, workspace_id, event_type, reference_id, created_at)
    VALUES (?, ?, 'generation', ?, ?)
  `).run(`generation:${generation.id}`, generation.workspaceId, generation.id, generation.createdAt);

  writeHistoryBackup(database, historyPath);
}

export function writeHistoryBackup(database: DatabaseSync, historyPath: string): void {
  const history = database.prepare(`
    SELECT id, workspace_id AS workspaceId, topic, caption, thumbnail_url AS thumbnailUrl,
      mode AS providerUsed, created_at AS createdAt, result_json AS resultJson
    FROM dev_generations ORDER BY created_at DESC LIMIT 500
  `).all() as Array<Omit<SavedGeneration, "result"> & { resultJson: string }>;
  const safeHistory = history.map(({ resultJson, ...generation }) => ({
    ...generation,
    result: parseGenerationResult(resultJson),
  }));
  writeFileSync(historyPath, `${JSON.stringify(safeHistory, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function parseGenerationResult(resultJson: string): Record<string, unknown> {
  try {
    const result: unknown = JSON.parse(resultJson);
    return result && typeof result === "object" && !Array.isArray(result)
      ? result as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

export function listGenerations(database: DatabaseSync, workspaceId: string, limit = 100): Record<string, unknown>[] {
  const rows = database.prepare(`
    SELECT id, workspace_id AS workspaceId, topic, caption, thumbnail_url AS thumbnailUrl,
      mode AS providerUsed, created_at AS createdAt, result_json AS resultJson
    FROM dev_generations WHERE workspace_id = ?
    ORDER BY created_at DESC LIMIT ?
  `).all(workspaceId, Math.min(500, Math.max(1, limit))) as Array<Omit<SavedGeneration, "result"> & { resultJson: string }>;
  return rows.map(({ resultJson, ...row }) => {
    const result = parseGenerationResult(resultJson);
    return Object.keys(result).length ? result : { ...row, status: "fallback" };
  });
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
