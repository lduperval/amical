import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let appModuleLoaded = false;
let accelerationDisabledAtAppImport = false;
const hostPlatform = process.platform;

// vi.mock factories are cached in the mock registry and survive
// vi.resetModules(), so per-test behavior (squirrel flag, app-module failure)
// must be registered with vi.doMock before each fresh import of the entry.
async function importEntry(
  opts: { started?: boolean; appError?: Error; packaged?: boolean } = {},
) {
  vi.resetModules();
  vi.doMock("electron-squirrel-startup", () => ({
    default: opts.started ?? false,
  }));
  vi.doMock("@/main/app", async () => {
    const { app } = await import("electron");
    accelerationDisabledAtAppImport =
      vi.mocked(app.disableHardwareAcceleration).mock.calls.length > 0;
    if (opts.appError) throw opts.appError;
    appModuleLoaded = true;
    return {};
  });

  // Resolve the native test harness before emulating another OS on Windows.
  const platform = process.platform;
  const platformMock = vi.spyOn(process, "platform", "get");
  platformMock.mockReturnValue(hostPlatform);
  const { app } = await import("electron");
  platformMock.mockReturnValue(platform);
  Reflect.set(app, "isPackaged", opts.packaged ?? false);
  await import("@/main/main");
  await vi.dynamicImportSettled();
  // dynamicImportSettled resolves when the import settles; the entry's .catch
  // continuation runs a tick later.
  await new Promise((resolve) => setTimeout(resolve, 0));

  // Return the electron mock instance the entry actually used.
  return await import("electron");
}

describe("main entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appModuleLoaded = false;
    accelerationDisabledAtAppImport = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("configures XWayland without forcing software rendering", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    vi.spyOn(process, "argv", "get").mockReturnValue(["amical"]);
    vi.stubEnv("XDG_SESSION_TYPE", "wayland");
    const { app } = await importEntry();

    expect(accelerationDisabledAtAppImport).toBe(false);
    expect(app.disableHardwareAcceleration).not.toHaveBeenCalled();
    expect(app.commandLine.appendSwitch).toHaveBeenCalledWith(
      "ozone-platform",
      "x11",
    );
  });

  it("allows software rendering as an explicit fallback", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    vi.spyOn(process, "argv", "get").mockReturnValue([
      "amical",
      "--disable-gpu",
    ]);
    vi.stubEnv("XDG_SESSION_TYPE", "wayland");
    const { app } = await importEntry();

    expect(accelerationDisabledAtAppImport).toBe(true);
    expect(app.disableHardwareAcceleration).toHaveBeenCalledOnce();
    expect(app.commandLine.appendSwitch).toHaveBeenCalledWith(
      "ozone-platform",
      "x11",
    );
  });

  it("preserves an explicit Ozone override", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    vi.spyOn(process, "argv", "get").mockReturnValue([
      "amical",
      "--ozone-platform=wayland",
    ]);
    vi.stubEnv("XDG_SESSION_TYPE", "wayland");
    const { app } = await importEntry();

    expect(app.disableHardwareAcceleration).not.toHaveBeenCalled();
    expect(app.commandLine.appendSwitch).not.toHaveBeenCalled();
  });

  it("leaves rendering unchanged outside Linux", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
    const { app } = await importEntry();

    expect(app.disableHardwareAcceleration).not.toHaveBeenCalled();
    expect(app.commandLine.appendSwitch).not.toHaveBeenCalled();
  });

  it("loads the app module", async () => {
    const { app, dialog } = await importEntry();

    expect(appModuleLoaded).toBe(true);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(app.exit).not.toHaveBeenCalled();
  });

  it("names development builds separately without renaming installed builds", async () => {
    const dev = await importEntry();
    expect(dev.app.setName).toHaveBeenCalledWith("AmicalDev");
    vi.clearAllMocks();
    const installed = await importEntry({ packaged: true });
    expect(installed.app.setName).not.toHaveBeenCalled();
  });

  it("keeps the installed Amical profile for the AmicalDev package", async () => {
    vi.stubGlobal("__AMICAL_DEV_PACKAGE", true);
    const { app } = await importEntry({ packaged: true });
    expect(app.setName).toHaveBeenCalledWith("AmicalDev");
    expect(app.setPath).toHaveBeenCalledWith(
      "userData",
      expect.stringMatching(/[/\\]Amical$/),
    );
  });

  it("shows an error dialog and exits when the app module fails to load", async () => {
    const { app, dialog } = await importEntry({
      appError: new Error("boom"),
    });

    expect(appModuleLoaded).toBe(false);
    expect(dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "Amical failed to start",
        detail: expect.stringContaining("Stage: module_load"),
      }),
    );
    expect(app.exit).toHaveBeenCalledWith(1);
  });

  it("quits when invoked as a Squirrel event hook", async () => {
    const { app } = await importEntry({ started: true });

    expect(app.quit).toHaveBeenCalled();
    // Hook processes must never load the app: reaching
    // requestSingleInstanceLock() would fire second-instance in the running
    // app and pop the main window mid-background-update.
    expect(appModuleLoaded).toBe(false);
  });
});
