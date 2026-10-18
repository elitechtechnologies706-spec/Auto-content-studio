import { runContentSchedulerTick } from "../../../api-server/dist/scheduler.mjs";

export const config = { schedule: "*/5 * * * *" };

export async function handler() {
  await runContentSchedulerTick();
  return { statusCode: 200, body: "Content scheduler completed." };
}
