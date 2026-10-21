import { runContentSchedulerTick } from "../../../api-server/dist/scheduler.mjs";

// Netlify invokes this on a ten-minute UTC cadence; posts keep their saved
// instant timestamps, and the scheduler publishes when scheduled_at is due.
export const config = { schedule: "*/10 * * * *" };

export async function handler() {
  await runContentSchedulerTick();
  return { statusCode: 200, body: "Scheduled post check completed." };
}
