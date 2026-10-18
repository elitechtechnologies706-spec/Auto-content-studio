import { runContentSchedulerTick } from "../../../api-server/dist/scheduler.mjs";

// Run frequently so scheduled posts publish close to their EAT time slots.
// This cadence also includes the requested daily 06:00 and 19:00 EAT checks.
export const config = { schedule: "*/5 * * * *" };

export async function handler() {
  await runContentSchedulerTick();
  return { statusCode: 200, body: "Autopilot publishing check completed." };
}
