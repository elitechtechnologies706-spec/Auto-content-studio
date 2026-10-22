import { runContentSchedulerTick } from "../../../api-server/dist/scheduler.mjs";

export const config = { schedule: "@hourly" };

export default async function checkScheduledPosts() {
  await runContentSchedulerTick();
  return new Response(
    JSON.stringify({ status: "ok", message: "Scheduled post check completed." }),
    { headers: { "Content-Type": "application/json" } },
  );
}
