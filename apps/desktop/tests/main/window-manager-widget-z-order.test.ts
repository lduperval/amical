import { EventEmitter } from "node:events";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { WindowManager } from "@main/core/window-manager";
import { screen } from "electron";

const originalPlatform = process.platform;

beforeEach(() => {
  Object.defineProperty(process, "platform", {
    configurable: true,
    value: "win32",
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(() => {
  Object.defineProperty(process, "platform", {
    configurable: true,
    value: originalPlatform,
  });
});

const createManager = () =>
  Object.create(WindowManager.prototype) as WindowManager;

describe("WindowManager widget z-order recovery", () => {
  it("restores always-on-top status whenever the Windows widget is shown", () => {
    const manager = createManager();
    let visible = false;
    const showInactive = vi.fn(() => {
      visible = true;
    });
    const setAlwaysOnTop = vi.fn();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
      isVisible: vi.fn(() => visible),
      showInactive,
      setAlwaysOnTop,
    });

    manager.showWidget();

    expect(showInactive).toHaveBeenCalledOnce();
    expect(setAlwaysOnTop).toHaveBeenNthCalledWith(1, true, "screen-saver");

    // Reassert even when the widget is already visible.
    manager.showWidget();

    expect(setAlwaysOnTop).toHaveBeenNthCalledWith(2, true, "screen-saver");
    expect(setAlwaysOnTop).toHaveBeenCalledTimes(2);
  });

  it("restores always-on-top status only for an existing visible widget", () => {
    const manager = createManager();
    const setAlwaysOnTop = vi.fn();
    const widgetWindow = {
      isDestroyed: vi.fn(() => false),
      isVisible: vi.fn(() => true),
      setAlwaysOnTop,
    };
    Reflect.set(manager, "widgetWindow", widgetWindow);

    manager.reassertWidgetZOrder();

    expect(setAlwaysOnTop).toHaveBeenCalledOnce();

    widgetWindow.isVisible.mockReturnValue(false);
    manager.reassertWidgetZOrder();

    widgetWindow.isVisible.mockReturnValue(true);
    widgetWindow.isDestroyed.mockReturnValue(true);
    manager.reassertWidgetZOrder();

    expect(setAlwaysOnTop).toHaveBeenCalledOnce();
  });

  it("does not change z-order outside Windows", () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "darwin",
    });
    const manager = createManager();
    const setAlwaysOnTop = vi.fn();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
      isVisible: vi.fn(() => true),
      setAlwaysOnTop,
    });

    manager.reassertWidgetZOrder();

    expect(setAlwaysOnTop).not.toHaveBeenCalled();
  });

  it("uses an input shape so the idle Linux pill is directly clickable", () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    const setIgnoreMouseEvents = vi.fn();
    const setShape = vi.fn();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
      getBounds: vi.fn(() => ({ x: 100, y: 200, width: 640, height: 320 })),
      setIgnoreMouseEvents,
      setShape,
    });

    manager.setWidgetIgnoreMouseEvents(true);

    expect(setShape).toHaveBeenCalledWith([
      { x: 261, y: 286, width: 118, height: 34 },
    ]);
    expect(setIgnoreMouseEvents).toHaveBeenCalledWith(false);

    // Hover/drag may make the pill interactive without enabling its backdrop.
    manager.setWidgetIgnoreMouseEvents(false, false);
    expect(setShape).toHaveBeenLastCalledWith([
      { x: 261, y: 286, width: 118, height: 34 },
    ]);

    manager.setWidgetIgnoreMouseEvents(false, true);

    expect(setShape).toHaveBeenLastCalledWith([
      { x: 0, y: 0, width: 640, height: 320 },
    ]);
  });

  it("updates the XWayland input shape to the rendered pill with equal padding", () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    const setShape = vi.fn();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: () => false,
      getBounds: () => ({ x: 0, y: 0, width: 640, height: 320 }),
      setShape,
    });
    manager.setWidgetControlSize({ width: 96, height: 24 });
    expect(setShape).toHaveBeenLastCalledWith([
      { x: 267, y: 286, width: 106, height: 34 },
    ]);
  });

  it.each(["win32", "darwin"])(
    "preserves mouse forwarding on %s",
    (platform) => {
      Object.defineProperty(process, "platform", {
        configurable: true,
        value: platform,
      });
      const manager = createManager();
      const setIgnoreMouseEvents = vi.fn();
      const setShape = vi.fn();
      Reflect.set(manager, "widgetWindow", {
        isDestroyed: () => false,
        setIgnoreMouseEvents,
        setShape,
      });
      manager.setWidgetIgnoreMouseEvents(false, false);
      manager.setWidgetIgnoreMouseEvents(true, false);
      expect(setIgnoreMouseEvents.mock.calls).toEqual([
        [false, { forward: true }],
        [true, { forward: true }],
      ]);
      expect(setShape).not.toHaveBeenCalled();
    },
  );

  it("keeps the Linux widget clear of a bottom dock", () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    Reflect.set(manager, "widgetEdgeInset", 0);

    const bounds = Reflect.get(manager, "getWidgetDefaultBounds").call(
      manager,
      { x: 0, y: 0, width: 1920, height: 1032 },
    );

    expect(bounds).toEqual({ x: 640, y: 688, width: 640, height: 320 });
  });

  it("keeps the pill anchored when a mascot grows the compact Linux window", () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    Reflect.set(manager, "widgetEdgeInset", 0);
    Reflect.set(manager, "linuxWindowingMode", "wayland");
    Reflect.set(manager, "widgetPosition", { xRatio: 0.5, yRatio: 0.8 });
    const workArea = { x: 0, y: 0, width: 1920, height: 1032 };
    const boundsFor = Reflect.get(manager, "getWidgetBoundsForWorkArea");

    manager.setWidgetControlSize({ width: 112, height: 24 });
    const idle = boundsFor.call(manager, workArea);
    manager.setWidgetControlSize({ width: 112, height: 92 });
    const recording = boundsFor.call(manager, workArea);

    expect(recording.height).toBe(idle.height + 68);
    expect(recording.y + recording.height).toBe(idle.y + idle.height);
  });

  it("follows the cursor after it settles on another display", () => {
    vi.useFakeTimers();
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    Reflect.set(manager, "widgetEdgeInset", 0);
    Reflect.set(manager, "widgetDisplayId", 1);
    const setBounds = vi.fn();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
      setBounds,
    });
    vi.mocked(screen.getCursorScreenPoint).mockReturnValue({ x: 2100, y: 500 });
    vi.mocked(screen.getDisplayNearestPoint).mockReturnValue({
      id: 2,
      workArea: { x: 1920, y: 0, width: 2560, height: 1400 },
    } as Electron.Display);

    Reflect.get(manager, "startCursorPolling").call(manager);
    vi.advanceTimersByTime(200);
    expect(setBounds).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);
    expect(setBounds).toHaveBeenCalledOnce();
    expect(setBounds).toHaveBeenCalledWith({
      x: 2880,
      y: 1056,
      width: 640,
      height: 320,
    });
    expect(Reflect.get(manager, "widgetDisplayId")).toBe(2);

    clearInterval(Reflect.get(manager, "cursorPollingInterval"));
  });

  it("persists a middle-button drag as a monitor-relative position", async () => {
    Object.defineProperty(process, "platform", {
      configurable: true,
      value: "linux",
    });
    const manager = createManager();
    Reflect.set(manager, "widgetEdgeInset", 0);
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    Reflect.set(manager, "settingsService", {
      getUISettings: vi.fn().mockResolvedValue({ theme: "system" }),
      updateSettings,
    });

    let bounds = { x: 640, y: 696, width: 640, height: 320 };
    const setBounds = vi.fn((next: Electron.Rectangle) => {
      bounds = next;
    });
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
      getBounds: vi.fn(() => bounds),
      setBounds,
    });
    const display = {
      id: 1,
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    } as Electron.Display;
    vi.mocked(screen.getDisplayNearestPoint).mockReturnValue(display);

    manager.beginWidgetDrag({ x: 100, y: 100 });
    manager.updateWidgetDrag({ x: 300, y: 0 });
    await manager.endWidgetDrag({ x: 300, y: 0 });

    expect(bounds).toEqual({ x: 840, y: 596, width: 640, height: 320 });
    expect(updateSettings).toHaveBeenCalledOnce();
    const saved = updateSettings.mock.calls[0][0].ui.widgetPosition;
    expect(saved.xRatio).toBeCloseTo(1160 / 1920);
    expect(saved.yRatio).toBeCloseTo(899 / 1040);

    const restored = Reflect.get(manager, "getWidgetBoundsForWorkArea").call(
      manager,
      { x: 1920, y: 0, width: 2560, height: 1400 },
    );
    expect(restored).toEqual({
      x: 3147,
      y: 907,
      width: 640,
      height: 320,
    });
  });

  it("reasserts only after the notes window has closed", () => {
    const manager = createManager();
    const notesWindow = Object.assign(new EventEmitter(), {
      isDestroyed: vi.fn(() => false),
    });
    const close = vi.fn();
    Reflect.set(manager, "notesWindowController", {
      getWindow: () => notesWindow,
      close,
    });
    const reassert = vi
      .spyOn(manager, "reassertWidgetZOrder")
      .mockImplementation(() => undefined);

    manager.closeNotesWindow();

    expect(close).toHaveBeenCalledOnce();
    expect(reassert).not.toHaveBeenCalled();

    notesWindow.emit("closed");

    expect(reassert).toHaveBeenCalledOnce();
  });

  it("reasserts when an existing widget window is ensured", async () => {
    const manager = createManager();
    Reflect.set(manager, "widgetWindow", {
      isDestroyed: vi.fn(() => false),
    });
    const reassert = vi
      .spyOn(manager, "reassertWidgetZOrder")
      .mockImplementation(() => undefined);

    await manager.ensureWidgetWindow();

    expect(reassert).toHaveBeenCalledOnce();
  });
});
