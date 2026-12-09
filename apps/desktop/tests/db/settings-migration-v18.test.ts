import { describe, expect, it } from "vitest";
import {
  CURRENT_SETTINGS_VERSION,
  migrateSettings,
} from "../../src/db/settings-migrations";
import { migrateToV18 } from "../../src/db/settings-migrations/v18";

const completedOnboarding = {
  completedVersion: 1,
  completedAt: "2026-01-01T00:00:00.000Z",
  selectedModelType: "local" as const,
};

describe("migrateToV18", () => {
  it("keeps telemetry on for installs that finished onboarding", () => {
    expect(migrateToV18({ onboarding: completedOnboarding }).telemetry).toEqual(
      { enabled: true },
    );
  });

  it("keeps telemetry on for signed-in installs still in onboarding", () => {
    expect(
      migrateToV18({
        auth: {
          isAuthenticated: true,
          idToken: null,
          refreshToken: null,
          accessToken: null,
          expiresAt: null,
        },
      }).telemetry,
    ).toEqual({ enabled: true });
  });

  it("leaves anonymous installs still in onboarding undecided", () => {
    expect(migrateToV18({ ui: { theme: "dark" } })).toEqual({
      ui: { theme: "dark" },
    });
  });

  it("keeps an explicit choice", () => {
    expect(
      migrateToV18({
        onboarding: completedOnboarding,
        telemetry: { enabled: false },
      }).telemetry,
    ).toEqual({ enabled: false });
  });

  it("migrates the formatting model for existing Linux v17 settings", () => {
    const model = "system-openrouter::language::test/model";
    const settings = migrateSettings(
      {
        modelProvidersConfig: { defaultLanguageModel: model },
        telemetry: { enabled: false },
      },
      17,
    );
    expect(settings.formatterConfig).toEqual({
      enabled: false,
      modelId: model,
      fallbackModelId: model,
    });
    expect(settings.modelProvidersConfig).not.toHaveProperty(
      "defaultLanguageModel",
    );
    expect(settings.telemetry).toEqual({ enabled: false });
  });

  it("is registered as the current migration", () => {
    expect(CURRENT_SETTINGS_VERSION).toBe(18);
    expect(
      migrateSettings({ onboarding: completedOnboarding }, 17).telemetry,
    ).toEqual({ enabled: true });
  });
});
