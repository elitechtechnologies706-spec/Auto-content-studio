import type { DatabaseSync } from "node:sqlite";

export type DevGenerationStats = {
  total_generated: number;
  total_posted: number;
  total_preview_only: number;
  success_rate: number;
  average_viral_score: number;
};

export function readGenerationStats(database: DatabaseSync, workspaceId: string): DevGenerationStats {
  const generated = Number((database.prepare(`
    SELECT COUNT(*) AS count FROM dev_generations WHERE workspace_id = ?
  `).get(workspaceId) as { count: number }).count);
  const posted = Number((database.prepare(`
    SELECT COUNT(*) AS count FROM dev_content_schedules
    WHERE workspace_id = ? AND status = 'posted'
  `).get(workspaceId) as { count: number }).count);
  const previews = Number((database.prepare(`
    SELECT COUNT(*) AS count FROM dev_content_schedules
    WHERE workspace_id = ? AND status = 'preview_only'
  `).get(workspaceId) as { count: number }).count);
  const scores = database.prepare(`
    SELECT result_json AS resultJson FROM dev_generations WHERE workspace_id = ?
  `).all(workspaceId) as Array<{ resultJson: string }>;
  const viralScores = scores.flatMap(({ resultJson }) => {
    try {
      const result = JSON.parse(resultJson) as { ai?: { viral?: { score?: unknown } } };
      const value = Number(result.ai?.viral?.score);
      return Number.isFinite(value) ? [value] : [];
    } catch {
      return [];
    }
  });
  const completed = posted + previews;
  return {
    total_generated: generated,
    total_posted: posted,
    total_preview_only: previews,
    success_rate: completed ? Math.round((posted / completed) * 100) : 0,
    average_viral_score: viralScores.length
      ? Math.round(viralScores.reduce((sum, score) => sum + score, 0) / viralScores.length)
      : 0,
  };
}
