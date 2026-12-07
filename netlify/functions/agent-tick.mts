import type { Config } from "@netlify/functions";
import { triggerBackground } from "../../server/http.ts";

// Scheduled functions stop after 30s, so this only kicks off the background run.
export default async () => {
  const site = process.env.URL;
  if (!site) return;
  await triggerBackground(site, "/api/internal/agent", {});
};

export const config: Config = { schedule: "*/5 * * * *" };
