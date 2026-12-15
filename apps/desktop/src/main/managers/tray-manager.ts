import {
  app,
  Tray,
  Menu,
  nativeImage,
  type MenuItemConstructorOptions,
} from "electron";
import * as path from "path";
import { logger } from "../logger";
import type { WindowManager } from "../core/window-manager";
import type { SettingsService } from "../../services/settings-service";
import type { AutoUpdaterService } from "../services/auto-updater";
import type { DesktopRecordingLifecycle } from "../lifecycle/live";
import { formatShortcut } from "../../utils/keycode-map";
import { isLinux, isMacOS, isWindows } from "../../utils/platform";
import { initMainI18n } from "../../i18n/main";
import { loadQuickMenuItems, type Translate } from "../menus/quick-menu";
import type { ShortcutsConfig } from "../../utils/shortcut-validation";

function isDevelopmentApp(): boolean {
  return !app.isPackaged || app.getName?.() === "AmicalDev";
}

function dictateHint(t: Translate, shortcuts: ShortcutsConfig): string | null {
  const pushToTalk = shortcuts.pushToTalk[0];
  return pushToTalk?.length
    ? t("widget.hint.dictate", { keys: formatShortcut(pushToTalk) })
    : null;
}

export interface TrayDependencies {
  settingsService: SettingsService;
  recordingLifecycle: DesktopRecordingLifecycle;
  autoUpdaterService: AutoUpdaterService;
  // The app menu's "Check for Updates" action.
  checkForUpdates: () => void;
}

export class TrayManager {
  private static instance: TrayManager | null = null;
  private tray: Tray | null = null;
  private windowManager: WindowManager | null = null;
  private deps: TrayDependencies | null = null;
  private t: Translate | null = null;
  private menuOpening = false;
  private stopShortcutsListener: (() => void) | null = null;

  private constructor() {}

  static getInstance(): TrayManager {
    if (!TrayManager.instance) {
      TrayManager.instance = new TrayManager();
    }
    return TrayManager.instance;
  }

  async initialize(
    windowManager: WindowManager,
    locale: string | null | undefined,
    deps: TrayDependencies,
  ): Promise<void> {
    this.windowManager = windowManager;
    this.deps = deps;
    const i18n = await initMainI18n(locale);
    this.t = i18n.t.bind(i18n);

    // Create tray icon
    const iconPath = this.getIconPath();
    logger.main.info(`Loading tray icon from: ${iconPath}`);

    const icon = nativeImage.createFromPath(iconPath);

    // Log icon details for debugging
    const size = icon.getSize();
    logger.main.info(
      `Icon loaded - Width: ${size.width}, Height: ${size.height}, Empty: ${icon.isEmpty()}`,
    );

    // On macOS, mark as template image for proper light/dark mode support
    // Use guid to persist menu bar position between app launches
    if (isMacOS()) {
      icon.setTemplateImage(true);
    }
    this.tray = new Tray(icon);

    this.tray.setToolTip(this.getToolTip(this.t));

    if (isLinux()) {
      // Linux StatusNotifierItem hosts open the registered menu on a primary
      // click. GNOME forwards activation (double-click) as Electron's click.
      this.tray.setContextMenu(this.buildLinuxMenu(this.t));
      this.tray.on("click", this.openWindow);
    } else {
      if (isWindows()) {
        this.tray.on("click", this.openWindow);
      } else {
        this.tray.on("click", this.openMenu);
      }
      this.tray.on("double-click", this.openWindow);
      this.tray.on("right-click", this.openMenu);
    }

    // The tooltip names the dictation shortcut.
    const onShortcutsChanged = () => void this.updateToolTip();
    deps.settingsService.on("shortcuts-changed", onShortcutsChanged);
    this.stopShortcutsListener = () =>
      deps.settingsService.off("shortcuts-changed", onShortcutsChanged);
    await this.updateToolTip();

    logger.main.info("Tray initialized successfully");
  }

  // Click and double-click can arrive before async window creation finishes.
  private openingWindow = false;
  private openWindow = () => this.openConsole("tray");

  async openConsole(source: string): Promise<void> {
    if (!this.windowManager || this.openingWindow) {
      return;
    }
    this.openingWindow = true;
    try {
      logger.main.info("Open console requested", { source });
      // During onboarding, focus the wizard instead of opening the main
      // window beside it (same guard as activate / second-instance).
      if (this.windowManager.focusOnboardingWindow()) {
        return;
      }
      await this.windowManager.createOrShowMainWindow();
    } catch (error) {
      logger.main.error("Failed to open window from tray", error);
    } finally {
      this.openingWindow = false;
    }
  }

  private getToolTip(t: Translate): string {
    return isDevelopmentApp()
      ? `AmicalDev (${app.getVersion()})`
      : t("tray.tooltip");
  }

  private async updateToolTip(): Promise<void> {
    const { tray, t, deps } = this;
    if (!tray || !t || !deps) {
      return;
    }
    try {
      const hint = dictateHint(t, await deps.settingsService.getShortcuts());
      const tooltip = this.getToolTip(t);
      tray.setToolTip(hint ? `${tooltip} · ${hint}` : tooltip);
    } catch (error) {
      logger.main.warn("Failed to update tray tooltip", error);
    }
  }

  private buildLinuxMenu(t: Translate): Menu {
    const isDevApp = isDevelopmentApp();
    return Menu.buildFromTemplate([
      ...(isDevApp
        ? [
            { label: "AmicalDev", enabled: false },
            { type: "separator" as const },
          ]
        : []),
      {
        label: t("tray.openConsole"),
        click: this.openWindow,
      },
      { type: "separator" as const },
      {
        label: t("tray.about"),
        click: () => app.showAboutPanel(),
      },
      {
        label: t("menu.version", { version: app.getVersion() }),
        enabled: false,
      },
      { type: "separator" as const },
      {
        label: isDevApp ? `${t("tray.quit")} AmicalDev` : t("tray.quit"),
        click: () => {
          logger.main.info("Quit requested from tray");
          app.quit();
        },
      },
    ]);
  }

  private openMenu = async () => {
    const { tray, t, deps, windowManager } = this;
    if (!tray || !t || !deps || !windowManager || this.menuOpening) {
      return;
    }
    this.menuOpening = true;
    try {
      const idle =
        deps.recordingLifecycle.getSnapshot().projection.publicState === "idle";
      const [shortcuts, quickItems] = await Promise.all([
        deps.settingsService.getShortcuts(),
        loadQuickMenuItems({
          t,
          settingsService: deps.settingsService,
          windowManager,
          idle,
        }),
      ]);
      const hint = dictateHint(t, shortcuts);

      const isDevApp = isDevelopmentApp();
      const template: MenuItemConstructorOptions[] = [
        ...(isDevApp ? [{ label: "AmicalDev", enabled: false }] : []),
        ...(hint
          ? [{ label: hint, enabled: false }, { type: "separator" as const }]
          : []),
        {
          label: t("tray.openConsole"),
          click: this.openWindow,
        },
        {
          label: t("menu.settings"),
          click: () =>
            windowManager.showMainWindowRoute("/settings/preferences"),
        },
        { type: "separator" as const },
        quickItems.microphone,
        quickItems.languages,
        { type: "separator" as const },
        quickItems.copyLastTranscript,
        ...(quickItems.hideWidget ? [quickItems.hideWidget] : []),
        { type: "separator" as const },
        this.buildUpdateItem(t, deps, idle),
        ...(isMacOS()
          ? [{ role: "about" as const }]
          : [
              {
                label: t("tray.about"),
                click: () => {
                  app.showAboutPanel();
                },
              },
            ]),
        {
          label: t("menu.version", { version: app.getVersion() }),
          enabled: false,
        },
        { type: "separator" as const },
        {
          label: isDevApp ? `${t("tray.quit")} AmicalDev` : t("tray.quit"),
          click: () => {
            logger.main.info("Quit requested from tray");
            app.quit();
          },
        },
      ];

      tray.popUpContextMenu(Menu.buildFromTemplate(template));
    } catch (error) {
      logger.main.error("Failed to open tray menu", error);
    } finally {
      this.menuOpening = false;
    }
  };

  private buildUpdateItem(
    t: Translate,
    deps: TrayDependencies,
    idle: boolean,
  ): MenuItemConstructorOptions {
    switch (deps.autoUpdaterService.getUpdateState()) {
      case "checking":
        return { label: t("settings.about.update.checking"), enabled: false };
      case "available":
        return {
          label: t("settings.about.update.downloading"),
          enabled: false,
        };
      case "downloaded":
        // Restarting mid-dictation would lose the recording.
        return {
          label: t("settings.about.update.restartButton"),
          enabled: idle,
          click: () => deps.autoUpdaterService.quitAndInstall(),
        };
      default:
        return {
          label: t("menu.checkForUpdates"),
          click: () => deps.checkForUpdates(),
        };
    }
  }

  private getIconPath(): string {
    // Linux panels show the PNG as-is, so use the full-color Amical icon.
    let iconName = "iconTemplate.png";
    if (isLinux()) {
      iconName = "icon-32x32.png";
    } else if (isWindows()) {
      iconName = "tray.ico";
    }

    if (app.isPackaged) {
      // When packaged, assets are placed next to the bundled resources path
      return path.join(process.resourcesPath, "assets", iconName);
    }

    // In development, rely on the project root returned by Electron
    // This avoids brittle relative traversals from the transpiled directory structure
    return path.join(app.getAppPath(), "assets", iconName);
  }

  cleanup(): void {
    this.stopShortcutsListener?.();
    this.stopShortcutsListener = null;
    //! DO NOT MANUALLY DESTROY, THIS RESETS THE TRAY POSITION
    //! EVEN IF IT SHOULDN'T
    /* if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy();
      this.tray = null;
      logger.main.info("Tray cleaned up");
    } */
  }
}
