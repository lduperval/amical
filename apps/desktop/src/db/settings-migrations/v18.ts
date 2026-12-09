import type { AppSettingsData } from "../schema";
import { migrateToV16 } from "./v16";
import { migrateToV17 } from "./v17";

// v17 -> v18: telemetry is now off until the user opts in or signs in. Before
// v16 a missing value meant on, so installs that finished onboarding (or are
// signed in) keep it on. Installs still in onboarding get the new default and
// choose during onboarding.
export function migrateToV18(data: unknown): AppSettingsData {
  // Upstream and the Linux fork shipped different v17 migrations. These
  // migrations are idempotent, so either upgrade path gets both changes.
  const oldData = migrateToV17(migrateToV16(data));
  if (oldData.telemetry?.enabled !== undefined) {
    return oldData;
  }
  if (!oldData.onboarding?.completedVersion && !oldData.auth?.isAuthenticated) {
    return oldData;
  }
  return { ...oldData, telemetry: { enabled: true } };
}
