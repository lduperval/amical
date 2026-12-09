import { SyncIdSchema } from "@amical/api-contracts/apps/v1";
import { observable } from "@trpc/server/observable";
import { createRouter, procedure } from "../trpc";
import { z } from "zod";
import { logger } from "@/main/logger";
import { getMainFeatureFlagState } from "@/main/utils/feature-flags";
import { NOTE_WINDOW_FEATURE_FLAG } from "@/utils/feature-flags";
import type { WidgetFeedItem } from "@/types/widget-feed";
import { audioInputRegistry } from "@/services/audio-input-registry";
import { showWidgetContextMenu } from "@/main/menus/widget-menu";

export const widgetRouter = createRouter({
  // Which Linux display backend the widget window lives on. Native Wayland
  // cannot be moved by the main process (see WindowManager); the renderer
  // then offers a compositor-driven drag handle instead.
  linuxWindowingMode: procedure.query(({ ctx }) =>
    ctx.services.windowManager.getLinuxWindowingMode(),
  ),

  drag: procedure
    .input(
      z.discriminatedUnion("phase", [
        z.object({
          phase: z.literal("start"),
          screenX: z.number().finite(),
          screenY: z.number().finite(),
        }),
        z.object({
          phase: z.literal("move"),
          screenX: z.number().finite(),
          screenY: z.number().finite(),
        }),
        z.object({
          phase: z.literal("end"),
          screenX: z.number().finite(),
          screenY: z.number().finite(),
        }),
      ]),
    )
    .mutation(async ({ ctx, input }) => {
      const windowManager = ctx.services.windowManager;
      const point = { x: input.screenX, y: input.screenY };

      if (input.phase === "start") {
        windowManager.beginWidgetDrag(point);
      } else if (input.phase === "move") {
        windowManager.updateWidgetDrag(point);
      } else {
        await windowManager.endWidgetDrag(point);
      }
      return true;
    }),

  setVisible: procedure
    .input(z.object({ visible: z.boolean() }))
    .mutation(({ ctx, input }) => {
      const windowManager = ctx.services.windowManager;

      if (input.visible) {
        windowManager.showWidget();
      } else {
        windowManager.hideWidget();
      }
      return true;
    }),

  setControlSize: procedure
    .input(
      z.object({
        width: z.number().int().min(1).max(640),
        height: z.number().int().min(1).max(320),
      }),
    )
    .mutation(({ ctx, input }) => {
      ctx.services.windowManager.setWidgetControlSize(input);
      return true;
    }),

  setIgnoreMouseEvents: procedure
    .input(
      z.object({
        ignore: z.boolean(),
        expanded: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const windowManager = ctx.services.windowManager;
      windowManager.setWidgetIgnoreMouseEvents(input.ignore, input.expanded);
      logger.main.debug("Set widget ignore mouse events", input);
      return true;
    }),

  openNotesWindow: procedure
    .input(
      z
        .object({
          noteId: SyncIdSchema.optional(),
        })
        .optional(),
    )
    .mutation(async ({ ctx, input }) => {
      const windowManager = ctx.services.windowManager;
      const featureFlagService = ctx.services.featureFlagService;
      const noteWindowFlag = await getMainFeatureFlagState(
        featureFlagService,
        NOTE_WINDOW_FEATURE_FLAG,
      );

      if (!noteWindowFlag.enabled) {
        logger.main.info("Skipped opening notes window: feature disabled", {
          flagKey: NOTE_WINDOW_FEATURE_FLAG,
          flagValue: noteWindowFlag.value,
          noteId: input?.noteId,
        });
        return false;
      }

      windowManager.openNotesWindow(input?.noteId);
      logger.main.info("Opened notes window", {
        noteId: input?.noteId,
      });
      return true;
    }),

  closeNotesWindow: procedure.mutation(({ ctx }) => {
    const windowManager = ctx.services.windowManager;
    windowManager.closeNotesWindow();
    logger.main.info("Closed notes window");
    return true;
  }),

  // The notification card's item.
  feedItem: procedure.subscription(({ ctx }) => {
    return observable<{ item: WidgetFeedItem | null }>((emit) => {
      const widgetFeedService = ctx.services.widgetFeedService;
      const push = () => emit.next({ item: widgetFeedService.get() });
      const unsubscribe = widgetFeedService.onChange(push);
      push();
      return unsubscribe;
    });
  }),

  markFeedDisplayed: procedure
    .input(z.object({ itemId: z.string() }))
    .mutation(({ ctx, input }) =>
      ctx.services.widgetFeedService.markDisplayed(input.itemId),
    ),

  closeFeedItem: procedure
    .input(z.object({ itemId: z.string(), clicked: z.boolean() }))
    .mutation(({ ctx, input }) =>
      ctx.services.widgetFeedService.close(input.itemId, input.clicked),
    ),

  // Navigate to a route in the main window (show and focus it first)
  navigateMainWindow: procedure
    .input(
      z.object({
        route: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const windowManager = ctx.services.windowManager;
      await windowManager.navigateMainWindow(input.route);

      logger.main.info("Navigated main window", {
        route: input.route,
      });
      return true;
    }),

  // Right-click on the widget: show the native menu at the cursor. Resolves
  // when the menu closes.
  showContextMenu: procedure.mutation(async ({ ctx }) => {
    await showWidgetContextMenu(ctx.services);
    return true;
  }),

  // The widget renderer reports the connected audio inputs, because main
  // cannot enumerate devices (used by the microphone menus).
  reportAudioInputs: procedure
    .input(
      z.object({
        defaultDeviceName: z.string(),
        devices: z.array(z.object({ deviceId: z.string(), label: z.string() })),
      }),
    )
    .mutation(({ input }) => {
      audioInputRegistry.set(input);
      return true;
    }),
});
