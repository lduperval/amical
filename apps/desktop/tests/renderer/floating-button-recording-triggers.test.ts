// @vitest-environment jsdom

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordingStatus } from "@/hooks/useRecording";
import catSprite from "@/components/dictation-avatars/cat.svg";

vi.mock("@/components/RippleWaveform", () => ({
  RippleWaveform: () =>
    React.createElement("span", { "data-testid": "waveform" }),
}));

const mocks = vi.hoisted(() => ({
  dragWidget: vi.fn(),
  setControlSize: vi.fn(),
  linuxWindowingMode: undefined as "x11" | "wayland" | "none" | undefined,
}));

vi.mock("@/hooks/useFeatureFlag", () => ({
  useFeatureFlag: () => ({ enabled: false }),
}));

vi.mock("@/trpc/react", () => ({
  api: {
    widget: {
      setControlSize: { useMutation: () => ({ mutate: mocks.setControlSize }) },
      openNotesWindow: {
        useMutation: () => ({ mutateAsync: vi.fn() }),
      },
      drag: {
        useMutation: () => ({ mutate: mocks.dragWidget }),
      },
      linuxWindowingMode: {
        useQuery: () => ({ data: mocks.linuxWindowingMode }),
      },
      showContextMenu: {
        useMutation: () => ({ mutateAsync: vi.fn() }),
      },
    },
    settings: {
      getShortcuts: {
        useQuery: () => ({ data: undefined, refetch: vi.fn() }),
      },
    },
  },
}));

vi.mock("@/renderer/widget/pass-through", () => ({
  setPassThroughReason: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { FloatingButton } from "@/renderer/widget/pages/widget/components/FloatingButton";

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.linuxWindowingMode = undefined;
  Object.defineProperty(window, "electronAPI", {
    configurable: true,
    value: undefined,
  });
});

describe("FloatingButton recording triggers", () => {
  it("uses the voice-reactive avatar only in regular dictation when enabled", () => {
    vi.useFakeTimers();
    const recordingStatus: RecordingStatus = {
      sessionId: "session-1",
      state: "recording",
      mode: "ptt",
      isDraft: false,
      stopKind: "none",
      stopOrigin: "none",
    };
    const audioLevelRef = { current: 0 };
    const props = {
      recordingStatus,
      audioLevelRef,
      startRecording: vi.fn(),
      stopRecording: vi.fn(),
      dismissRecording: vi.fn(),
      hintAllowed: true,
    };
    const view = render(React.createElement(FloatingButton, props));
    expect(screen.getByTestId("waveform")).toBeTruthy();

    view.rerender(
      React.createElement(FloatingButton, {
        ...props,
        showDictationAvatar: true,
        dictationAvatar: "cat",
      }),
    );
    expect(screen.queryByTestId("waveform")).toBeNull();
    const avatar = view.container.querySelector<HTMLElement>("[data-pose]");
    expect(
      avatar?.querySelector<HTMLElement>(".dictation-avatar-sprite")?.style
        .backgroundImage,
    ).toBe(`url("${catSprite}")`);
    expect(avatar?.dataset.pose).toBe("quiet");
    expect(avatar?.style.width).toBe("60px");
    expect(avatar?.dataset.duringDictation).toBe("true");

    audioLevelRef.current = 0.3;
    vi.advanceTimersByTime(80);
    expect(avatar?.dataset.pose).toBe("speaking");
    audioLevelRef.current = 0.7;
    vi.advanceTimersByTime(80);
    expect(avatar?.dataset.pose).toBe("loud");
    const finish = screen.getByRole("button", {
      name: "widget.controls.finish",
    });
    expect(
      avatar!.compareDocumentPosition(finish) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "widget.controls.cancel" }),
    ).toBeTruthy();

    view.rerender(
      React.createElement(FloatingButton, {
        ...props,
        recordingStatus: { ...recordingStatus, isDraft: true },
        showDictationAvatar: true,
      }),
    );
    expect(screen.getByTestId("waveform")).toBeTruthy();
    expect(avatar?.isConnected).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports the actual pill size initially and when its dimensions change", () => {
    Object.defineProperty(window, "electronAPI", {
      configurable: true,
      value: { platform: "linux" },
    });
    let width = 108;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ width, height: 24 }) as DOMRect,
    );
    let notifyResize: () => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notifyResize = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const view = render(
      React.createElement(FloatingButton, {
        recordingStatus: {
          sessionId: null,
          state: "idle",
          mode: "ptt",
          isDraft: false,
          stopKind: "none",
          stopOrigin: "none",
        },
        audioLevelRef: { current: 0 },
        startRecording: vi.fn(),
        stopRecording: vi.fn(),
        dismissRecording: vi.fn(),
        hintAllowed: true,
      }),
    );
    expect(mocks.setControlSize).toHaveBeenLastCalledWith({
      width: 108,
      height: 24,
    });
    width = 136;
    notifyResize();
    expect(mocks.setControlSize).toHaveBeenLastCalledWith({
      width: 136,
      height: 24,
    });
    view.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("keeps an idle Linux recording control visible and clickable", () => {
    Object.defineProperty(window, "electronAPI", {
      configurable: true,
      value: { platform: "linux" },
    });
    const startRecording = vi.fn().mockResolvedValue(undefined);

    render(
      React.createElement(FloatingButton, {
        recordingStatus: {
          sessionId: null,
          state: "idle",
          mode: "ptt",
          isDraft: false,
          stopKind: "none",
          stopOrigin: "none",
        },
        audioLevelRef: { current: 0 },
        startRecording,
        stopRecording: vi.fn(),
        dismissRecording: vi.fn(),
        hintAllowed: true,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    expect(startRecording).toHaveBeenCalledOnce();
  });

  it("moves the bubble with a middle-button pointer drag", () => {
    Object.defineProperty(window, "electronAPI", {
      configurable: true,
      value: { platform: "linux" },
    });

    render(
      React.createElement(FloatingButton, {
        recordingStatus: {
          sessionId: null,
          state: "idle",
          mode: "ptt",
          isDraft: false,
          stopKind: "none",
          stopOrigin: "none",
        },
        audioLevelRef: { current: 0 },
        startRecording: vi.fn(),
        stopRecording: vi.fn(),
        dismissRecording: vi.fn(),
        hintAllowed: true,
      }),
    );

    const button = screen.getByRole("button", { name: "Start recording" });
    const bubble = button.parentElement?.parentElement;
    expect(bubble).not.toBeNull();

    fireEvent.pointerDown(bubble!, {
      button: 1,
      buttons: 4,
      pointerId: 7,
      screenX: 100,
      screenY: 200,
    });
    fireEvent.pointerMove(bubble!, {
      buttons: 4,
      pointerId: 7,
      screenX: 140,
      screenY: 230,
    });
    fireEvent.pointerUp(bubble!, {
      button: 1,
      pointerId: 7,
      screenX: 140,
      screenY: 230,
    });

    expect(mocks.dragWidget.mock.calls.map(([input]) => input)).toEqual([
      { phase: "start", screenX: 100, screenY: 200 },
      { phase: "move", screenX: 140, screenY: 230 },
      { phase: "end", screenX: 140, screenY: 230 },
    ]);
  });

  it("offers a compositor drag grip on native Wayland instead of main-process drags", () => {
    Object.defineProperty(window, "electronAPI", {
      configurable: true,
      value: { platform: "linux" },
    });
    mocks.linuxWindowingMode = "wayland";

    render(
      React.createElement(FloatingButton, {
        recordingStatus: {
          sessionId: null,
          state: "idle",
          mode: "ptt",
          isDraft: false,
          stopKind: "none",
          stopOrigin: "none",
        },
        audioLevelRef: { current: 0 },
        startRecording: vi.fn(),
        stopRecording: vi.fn(),
        dismissRecording: vi.fn(),
        hintAllowed: true,
      }),
    );

    // The grip hands the drag to the compositor (xdg_toplevel move); the
    // main process cannot move a native Wayland window itself.
    // jsdom does not model the vendor property, so read what React set.
    const grip = screen.getByTitle("Drag to move");
    expect(
      (grip.style as unknown as { WebkitAppRegion?: string }).WebkitAppRegion,
    ).toBe("drag");

    const button = screen.getByRole("button", { name: "Start recording" });
    const bubble = button.parentElement?.parentElement;
    fireEvent.pointerDown(bubble!, {
      button: 1,
      buttons: 4,
      pointerId: 3,
      screenX: 10,
      screenY: 10,
    });
    fireEvent.pointerUp(bubble!, {
      button: 1,
      pointerId: 3,
      screenX: 10,
      screenY: 10,
    });
    expect(mocks.dragWidget).not.toHaveBeenCalled();
  });

  it.each(
    [
      {
        state: "recording",
        button: "widget.controls.cancel",
        expected: "dismiss",
      },
      {
        state: "starting",
        button: "widget.controls.cancel",
        expected: "dismiss",
      },
      {
        state: "recording",
        button: "widget.controls.finish",
        expected: "stop",
      },
      {
        state: "starting",
        button: "widget.controls.finish",
        expected: "stop",
      },
    ].flatMap((test) =>
      (["ptt", "hands-free"] as const).map((mode) => ({ ...test, mode })),
    ),
  )(
    "routes $button while $state in $mode mode",
    ({ state, button, expected, mode }) => {
      const startRecording = vi.fn().mockResolvedValue(undefined);
      const stopRecording = vi.fn().mockResolvedValue(undefined);
      const dismissRecording = vi.fn().mockResolvedValue(undefined);
      const recordingStatus: RecordingStatus = {
        sessionId: "session-1",
        state: state as "starting" | "recording",
        mode,
        isDraft: false,
        stopKind: "none",
        stopOrigin: "none",
      };

      render(
        React.createElement(FloatingButton, {
          recordingStatus,
          audioLevelRef: { current: 0 },
          startRecording,
          stopRecording,
          dismissRecording,
          hintAllowed: true,
        }),
      );

      fireEvent.click(screen.getByRole("button", { name: button }));

      expect(stopRecording).toHaveBeenCalledTimes(expected === "stop" ? 1 : 0);
      expect(dismissRecording).toHaveBeenCalledTimes(
        expected === "dismiss" ? 1 : 0,
      );
      expect(startRecording).not.toHaveBeenCalled();
    },
  );
});
