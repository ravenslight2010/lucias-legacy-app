import { releaseBrowserWebServers } from "../playwright.release-servers";

const IMPORT_GOLD_DISABLED_TEST_ENV = {
  IMPORT_GOLD_ENABLED: "false",
  IMPORT_GOLD_SOURCE_USE_APPROVED: "false",
  IMPORT_GOLD_RETENTION_APPROVED: "false",
  IMPORT_GOLD_LOCAL_LIVE: "false",
  IMPORT_GOLD_LOCAL_ENABLED: "false",
  IMPORT_GOLD_LOCAL_BASE_URL: "",
  IMPORT_GOLD_CLEANUP_ENABLED: "false",
  IMPORT_GOLD_APPROVAL_RECORD_REF: "",
  IMPORT_GOLD_PRIVACY_REVIEW_STATUS: "not_required",
};

export function applyImportGoldDisabledTestEnvironment(): void {
  Object.assign(process.env, IMPORT_GOLD_DISABLED_TEST_ENV);
}

export function importGoldTestWebServers(
  overrides: Record<string, string> = {},
): ReturnType<typeof releaseBrowserWebServers> {
  const configured = releaseBrowserWebServers();
  if (!configured) return configured;
  const servers = Array.isArray(configured) ? configured : [configured];
  const withDisabledImportGold = servers.map((server, index) =>
    index === 0
      ? { ...server, env: { ...server.env, ...IMPORT_GOLD_DISABLED_TEST_ENV, ...overrides } }
      : server,
  );
  return Array.isArray(configured) ? withDisabledImportGold : withDisabledImportGold[0];
}
