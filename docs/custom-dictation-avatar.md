# Create a custom dictation avatar

In **Settings → Preferences**, choose Original, Cat, Dog, Octopus, or Gnome under **Avatar character**. To use your own artwork for **Original**, replace [the bundled robot](../apps/desktop/src/components/dictation-avatar.png) in the checkout before building the desktop app.

## Sprite sheet requirements

| Property  | Requirement                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| File name | `dictation-avatar.png`                                                                                           |
| Format    | PNG with a transparent background. Export as 8-bit RGBA for the same format as the bundled sprite.               |
| Canvas    | 20 px wide × 80 px tall                                                                                          |
| Layout    | One column of four 20 × 20 px frames stacked vertically. The frame cells touch and fill the canvas edge to edge. |

The table gives the frame order from the top of the image.

| Rows (zero-based) | Expression    | When it appears                                                                          |
| ----------------- | ------------- | ---------------------------------------------------------------------------------------- |
| 0–19              | Listening     | At recording startup and during pauses. This is also the resting expression in Settings. |
| 20–39             | Speaking      | When the microphone picks up speech.                                                     |
| 40–59             | Louder speech | When the voice level rises. Amical also lifts and stretches the character.               |
| 60–79             | Blink         | Briefly during the blink animation. Draw the eyes closed.                                |

Keep the character centered and its base at the same position in all four frames. Leave the area around the character transparent, including any space you need inside each frame. Changes to the eyes or mouth can be as small as one pixel. A simple silhouette and a high-contrast palette help the expressions read at small sizes.

Amical renders each frame at **60 × 60 px** during dictation and **40 × 40 px** in Settings. It scales the artwork with nearest-neighbor rendering. The floating motion, stretch, and orbiting spark come from the app, so the PNG only needs to contain the four poses.

## Replace and test it

1. Export your sprite sheet as `apps/desktop/src/components/dictation-avatar.png`, replacing the bundled file in your checkout.
2. Run or rebuild Amical from that checkout. Open **Settings → Preferences**, select **Original**, and turn on **Dictation avatar**.
3. Start a regular dictation. Pause, speak at a normal level, and then speak a little louder. Check that all three voice poses stay aligned and that the blink appears during a longer dictation.

The Settings preview follows the system's reduced-motion preference. Enabling the avatar enables its animation while you dictate.
