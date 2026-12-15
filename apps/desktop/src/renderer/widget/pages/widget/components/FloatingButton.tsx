import React, { useState, useRef, useEffect, type RefObject } from "react";
import { NotebookPen, Check, X, Pencil, GripVertical } from "lucide-react";
import { RippleWaveform } from "@/components/RippleWaveform";
import type { DictationAvatarId } from "@/constants/dictation-avatars";
import { DictationAvatar } from "@/components/DictationAvatar";
import type { RecordingStatus } from "@/hooks/useRecording";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import { api } from "@/trpc/react";
import { NOTE_WINDOW_FEATURE_FLAG } from "@/utils/feature-flags";
import { setPassThroughReason } from "../../../pass-through";
import { useTranslation } from "react-i18next";
import { KeycapSentence, KEYS_SENTINEL } from "@/components/keycap-sentence";

const DEBOUNCE_DELAY = 100; // milliseconds
// The pill sits where the cursor often passes, so wait before the hint shows.
const HINT_DELAY = 500; // milliseconds

type ControlButtonProps = {
  label: string;
  onClick: (e: React.MouseEvent) => void;
};

// Stop = commit: finish + transcribe + paste
const StopButton: React.FC<ControlButtonProps> = ({ label, onClick }) => (
  <button
    onClick={onClick}
    className="flex items-center justify-center w-[16px] h-[16px] rounded-full bg-widget-control transition-colors hover:bg-widget-control/90"
    aria-label={label}
    title={label}
  >
    <Check
      className="w-[13px] h-[13px] text-widget-control-foreground"
      strokeWidth={3.5}
    />
  </button>
);

// Dismiss = discard: abort + save audio to history, no paste
const DismissButton: React.FC<ControlButtonProps> = ({ label, onClick }) => (
  <button
    onClick={onClick}
    className="flex items-center justify-center w-[16px] h-[16px] rounded-full bg-widget-control-muted transition-colors hover:bg-widget-control-muted/80"
    aria-label={label}
    title={label}
  >
    <X
      className="w-[13px] h-[13px] text-widget-control-muted-foreground"
      strokeWidth={3.5}
    />
  </button>
);

// Indigo pencil marking a draft (instruct) session in the FAB (dictating + processing).
// mr-2 adds gap between the glyph and the waveform/dots that follow it.
const DraftPen: React.FC = () => (
  <Pencil
    className="w-[13px] h-[13px] text-brand shrink-0 mr-2"
    strokeWidth={2}
  />
);

// Separate component for the processing indicator. Draft (instruct) sessions add
// an indigo pen glyph so "drafting…" reads differently from normal dictation;
// the dots stay blue in both cases.
const ProcessingIndicator: React.FC<{ isDraft?: boolean }> = ({ isDraft }) => (
  <div className="flex gap-1.5 items-center justify-center flex-1 h-6">
    {isDraft && <DraftPen />}
    <div className="flex gap-[4px] items-center">
      <div className="w-[4px] h-[4px] bg-blue-500 rounded-full animate-bounce [animation-delay:-0.3s]" />
      <div className="w-[4px] h-[4px] bg-blue-500 rounded-full animate-bounce [animation-delay:-0.15s]" />
      <div className="w-[4px] h-[4px] bg-blue-500 rounded-full animate-bounce" />
    </div>
  </div>
);

interface FloatingButtonProps {
  recordingStatus: RecordingStatus;
  showDictationAvatar?: boolean;
  dictationAvatar?: DictationAvatarId;
  audioLevelRef: RefObject<number>;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;
  dismissRecording: () => Promise<void>;
  // False while a toast or feed card is on screen; the hint stays hidden.
  hintAllowed: boolean;
}

export const FloatingButton: React.FC<FloatingButtonProps> = ({
  recordingStatus,
  showDictationAvatar = false,
  dictationAvatar,
  audioLevelRef,
  startRecording,
  stopRecording,
  dismissRecording,
  hintAllowed,
}) => {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const leaveTimeoutRef = useRef<NodeJS.Timeout | null>(null); // Ref for debounce timeout
  const clickTimeRef = useRef<number | null>(null); // Track when user clicked
  const dragPointerRef = useRef<{
    pointerId: number;
    screenX: number;
    screenY: number;
  } | null>(null);
  const [isHintVisible, setIsHintVisible] = useState(false);
  const hintTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Refetched when a hint starts, so a binding changed in Settings shows.
  const shortcutsQuery = api.settings.getShortcuts.useQuery();
  const pushToTalkKeys = shortcutsQuery.data?.pushToTalk[0] ?? [];

  const controlRef = useRef<HTMLDivElement>(null);
  const { mutate: setControlSize } = api.widget.setControlSize.useMutation();
  const openNotesWindow = api.widget.openNotesWindow.useMutation();
  const dragWidget = api.widget.drag.useMutation();
  const showContextMenu = api.widget.showContextMenu.useMutation();
  const noteWindowFeatureFlag = useFeatureFlag(NOTE_WINDOW_FEATURE_FLAG);
  const isLinux = window.electronAPI?.platform === "linux";
  const linuxWindowingMode = api.widget.linuxWindowingMode.useQuery(undefined, {
    enabled: isLinux,
    staleTime: Infinity,
  });
  // Native Wayland: the main process cannot move the window, so the pill
  // carries a grip that starts a compositor-driven move (app-region drag).
  const usesCompositorDrag = isLinux && linuxWindowingMode.data === "wayland";

  // Follow the rendered pill through hover, recording, and draft transitions.
  // Report CSS pixels: Electron uses the same units for window dimensions.
  useEffect(() => {
    const control = controlRef.current;
    if (!isLinux || !control) return;
    const reportSize = () => {
      const width = Math.ceil(control.getBoundingClientRect().width);
      const height = Math.ceil(control.getBoundingClientRect().height);
      if (width > 0 && height > 0) setControlSize({ width, height });
    };
    reportSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reportSize);
    observer.observe(control);
    return () => observer.disconnect();
  }, [isLinux, setControlSize]);

  // Release the hover pass-through reason if the FAB unmounts mid-hover (e.g.
  // a draft review takes over the widget), so it can't pin the window
  // clickable after the FAB is gone.
  useEffect(() => {
    return () => {
      setPassThroughReason("hover", false);
      setPassThroughReason("drag", false);
      if (hintTimeoutRef.current) {
        clearTimeout(hintTimeoutRef.current);
      }
    };
  }, []);

  const hideHint = () => {
    if (hintTimeoutRef.current) {
      clearTimeout(hintTimeoutRef.current);
      hintTimeoutRef.current = null;
    }
    setIsHintVisible(false);
  };

  useEffect(() => {
    if (recordingStatus.state !== "idle") {
      hideHint();
    }
  }, [recordingStatus.state]);

  // STARTING is a brief handshake before renderer capture begins; keep the
  // widget expanded and waveform-shaped like the pre-FSM flow.
  const isRecording =
    recordingStatus.state === "recording" ||
    recordingStatus.state === "starting";
  // Dismissals show no processing indicator: nothing is being transcribed
  // (stopKind, D7) — the widget collapses as if the session never was.
  const isStopping =
    recordingStatus.state === "stopping" &&
    recordingStatus.stopKind !== "dismiss";
  const isNoteWindowEnabled = noteWindowFeatureFlag.enabled;
  // Draft (instruct) session: show a distinct indicator while dictating + processing.
  const isDraft = recordingStatus.isDraft;
  const showAvatar = showDictationAvatar && isRecording && !isDraft;

  // Track when recording state changes to "recording" after a click
  useEffect(() => {
    if (recordingStatus.state === "recording" && clickTimeRef.current) {
      const timeSinceClick = performance.now() - clickTimeRef.current;
      console.log(
        `FAB: Recording state became 'recording' ${timeSinceClick.toFixed(2)}ms after user click`,
      );
      clickTimeRef.current = null; // Reset
    }
  }, [recordingStatus.state]);

  // Handler for widget click to start recording in hands-free mode
  const handleButtonClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    hideHint();
    const clickTime = performance.now();
    clickTimeRef.current = clickTime;
    console.log("FAB: Button clicked at", clickTime);
    console.log("FAB: Current status:", recordingStatus);

    if (recordingStatus.state === "idle") {
      const startRecordingCallTime = performance.now();
      await startRecording();
      const startRecordingReturnTime = performance.now();
      console.log(
        `FAB: startRecording() call took ${(startRecordingReturnTime - startRecordingCallTime).toFixed(2)}ms to return`,
      );
      console.log("FAB: Started hands-free recording");
    } else {
      console.log("FAB: Already recording, ignoring click");
      clickTimeRef.current = null; // Reset since we're not starting
    }
  };

  // A manual stop must also rescue a PTT session whose key-up was lost.
  const handleStopClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation(); // Prevent triggering the main button click
    console.log("FAB: Stopping recording");
    await stopRecording();
  };

  // Handler for dismiss button in hands-free mode
  const handleDismissClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    console.log("FAB: Dismissing recording");
    await dismissRecording();
  };

  const handleOpenNotesClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isNoteWindowEnabled) {
      return;
    }
    try {
      await openNotesWindow.mutateAsync();
    } catch (error) {
      console.error("Failed to open notes window widget", error);
    }
  };

  // Right-click opens the native widget menu (main builds it). Idle only.
  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (recordingStatus.state !== "idle") {
      return;
    }
    hideHint();
    try {
      await showContextMenu.mutateAsync();
    } catch (error) {
      console.error("Failed to show the widget menu", error);
    }
    // A native menu can swallow mouseleave, so drop hover; a mouse move over
    // the pill restores it.
    setIsHovered(false);
    setPassThroughReason("hover", false);
  };

  // Debounced mouse leave handler
  const handleMouseLeave = () => {
    hideHint();
    if (leaveTimeoutRef.current) {
      clearTimeout(leaveTimeoutRef.current);
    }
    leaveTimeoutRef.current = setTimeout(() => {
      setIsHovered(false);
      // Drop only the hover reason; the controller keeps the widget clickable
      // if a toast or draft review still needs it.
      setPassThroughReason("hover", false);
    }, DEBOUNCE_DELAY);
  };

  // Mouse enter handler - clears any pending leave timeout
  const handleMouseEnter = () => {
    if (leaveTimeoutRef.current) {
      clearTimeout(leaveTimeoutRef.current);
      leaveTimeoutRef.current = null;
    }
    setIsHovered(true);
    // Make the widget clickable while hovered.
    setPassThroughReason("hover", true);
    if (
      recordingStatus.state === "idle" &&
      !isHintVisible &&
      !hintTimeoutRef.current
    ) {
      void shortcutsQuery.refetch();
      hintTimeoutRef.current = setTimeout(() => {
        hintTimeoutRef.current = null;
        setIsHintVisible(true);
      }, HINT_DELAY);
    }
  };

  const handleMouseMove = () => {
    if (!isHovered) {
      handleMouseEnter();
    }
  };

  const handleDragPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Reserve the primary button for recording. Middle-button dragging avoids
    // accidental movement during the control's normal click interaction.
    if (event.button !== 1 || usesCompositorDrag) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    dragPointerRef.current = {
      pointerId: event.pointerId,
      screenX: event.screenX,
      screenY: event.screenY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setIsDragging(true);
    setPassThroughReason("drag", true);
    dragWidget.mutate({
      phase: "start",
      screenX: event.screenX,
      screenY: event.screenY,
    });
  };

  const handleDragPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const dragPointer = dragPointerRef.current;
    if (!dragPointer || dragPointer.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    dragPointer.screenX = event.screenX;
    dragPointer.screenY = event.screenY;
    dragWidget.mutate({
      phase: "move",
      screenX: event.screenX,
      screenY: event.screenY,
    });
  };

  const finishDrag = (
    event: React.PointerEvent<HTMLDivElement>,
    useLastPoint = false,
  ) => {
    const dragPointer = dragPointerRef.current;
    if (!dragPointer || dragPointer.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const screenX = useLastPoint ? dragPointer.screenX : event.screenX;
    const screenY = useLastPoint ? dragPointer.screenY : event.screenY;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragPointerRef.current = null;
    setIsDragging(false);
    dragWidget.mutate({ phase: "end", screenX, screenY });
    setPassThroughReason("drag", false);
  };

  // Linux uses this control as the primary fallback on desktops without the
  // Global Shortcuts portal, so keep the full button visible and clickable
  // instead of collapsing it to the subtle hover-only strip.
  const isWidgetActive = isLinux || isRecording || isStopping || isHovered;
  const showHint =
    isHintVisible &&
    hintAllowed &&
    recordingStatus.state === "idle" &&
    pushToTalkKeys.length > 0;
  const showNotesAction =
    isNoteWindowEnabled && isHovered && !isRecording && !isStopping;
  // The compositor-drag grip adds 12px so the content keeps its width.
  const sizeClass = !isWidgetActive
    ? "h-[8px] w-[48px]"
    : showNotesAction
      ? usesCompositorDrag
        ? "h-[24px] w-[136px]"
        : "h-[24px] w-[124px]"
      : isRecording
        ? usesCompositorDrag
          ? "h-[24px] w-[112px]"
          : "h-[24px] w-[100px]"
        : isDraft
          ? usesCompositorDrag
            ? "h-[24px] w-[128px]"
            : "h-[24px] w-[116px]"
          : usesCompositorDrag
            ? "h-[24px] w-[108px]"
            : "h-[24px] w-[96px]";

  // Function to render widget content based on state
  const renderWidgetContent = () => {
    if (!isWidgetActive) return null;

    // Show processing indicator when stopping.
    if (isStopping) {
      return <ProcessingIndicator isDraft={isDraft} />;
    }

    // Keep an explicit stop and dismiss available regardless of input mode.
    if (isRecording) {
      return (
        <>
          <div className="h-full items-center flex ml-[5px]">
            <DismissButton
              label={t("widget.controls.cancel")}
              onClick={handleDismissClick}
            />
          </div>
          <div className="justify-center items-center flex flex-1 gap-1 min-w-0">
            {isDraft && <DraftPen />}
            {!showAvatar && (
              <RippleWaveform levelRef={audioLevelRef} isRecording />
            )}
          </div>
          <div className="h-full items-center flex mr-[5px]">
            <StopButton
              label={t("widget.controls.finish")}
              onClick={handleStopClick}
            />
          </div>
        </>
      );
    }

    // Show waveform visualization for all other states
    return (
      <>
        <button
          className="justify-center items-center flex flex-1 gap-1 h-full"
          role="button"
          onClick={handleButtonClick}
          aria-label={isRecording ? "Recording" : "Start recording"}
        >
          {isDraft && <DraftPen />}
          <RippleWaveform levelRef={audioLevelRef} isRecording={isRecording} />
        </button>

        {showNotesAction && (
          <button
            className="h-full px-2 flex items-center justify-center text-white/80 hover:text-white transition-colors"
            onClick={handleOpenNotesClick}
            aria-label={t("settings.notes.note.actions.openInNotesWindow")}
            title={t("settings.notes.note.actions.openInNotesWindow")}
          >
            <NotebookPen className="w-[14px] h-[14px]" />
          </button>
        )}
      </>
    );
  };

  const control = (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onPointerDown={handleDragPointerDown}
      onPointerMove={handleDragPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={(event) => finishDrag(event, true)}
      onAuxClick={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onMouseMove={handleMouseMove}
      onContextMenu={handleContextMenu}
      className={`
        relative shrink-0 transition-all duration-200 ease-in-out
        ${sizeClass}
        bg-black/70 rounded-[24px] backdrop-blur-md ring-[1px] ring-black/60 shadow-[0px_0px_15px_0px_rgba(0,0,0,0.40)]
        before:content-[''] before:absolute before:inset-[1px] before:rounded-[23px] before:outline before:outline-white/15 before:pointer-events-none
        ${isDragging ? "cursor-grabbing" : "cursor-pointer"} select-none
      `}
      style={{ pointerEvents: "auto" }}
    >
      {showHint && (
        <div className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-lg bg-black/85 px-2.5 py-1.5 ring-1 ring-white/15 shadow-[0px_0px_15px_0px_rgba(0,0,0,0.40)]">
          <KeycapSentence
            className="whitespace-nowrap text-[12px] font-medium text-white"
            sentence={t("widget.hint.dictate", { keys: KEYS_SENTINEL })}
            codes={pushToTalkKeys}
            kbdClassName="rounded-[4px] border border-white/20 bg-white/15 px-1 py-px font-mono text-[10.5px] font-semibold"
          />
        </div>
      )}
      {isWidgetActive && (
        <div className="flex gap-[2px] h-full w-full justify-between">
          {usesCompositorDrag && (
            <div
              className="h-full w-[12px] shrink-0 flex items-center justify-center cursor-grab active:cursor-grabbing text-white/60"
              title="Drag to move"
              style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
            >
              <GripVertical className="w-[10px] h-[14px]" strokeWidth={2} />
            </div>
          )}
          {renderWidgetContent()}
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={controlRef}
      className={`pointer-events-none flex shrink-0 flex-col items-center ${isLinux ? "mb-[5px]" : "mb-2"}`}
    >
      {showAvatar && (
        <div className="relative z-10 -mb-2 flex h-[76px] items-end justify-center">
          <DictationAvatar
            avatar={dictationAvatar}
            size={60}
            duringDictation
            levelRef={
              recordingStatus.state === "recording" ? audioLevelRef : undefined
            }
          />
        </div>
      )}
      {control}
    </div>
  );
};
