# Dictation avatar and live transcription preview

The **Dictation avatar** switch in Settings → Preferences brings a mascot to the upper edge of the regular dictation widget. The robot floats and blinks while a spark moves around it, even during pauses. Once the microphone is active, changes in voice level lift and stretch the body and change its expression. The option defaults to off, including for existing installations.

See the [custom avatar guide](../custom-dictation-avatar.md) for the sprite sheet format and replacement steps. The widget samples the voice level every 80 ms and keeps the recording controls independently clickable.

## Follow-up: live transcription preview

Display provisional text in the widget while the user speaks, with either the avatar or the waveform. Audio capture and final delivery can use the existing session. The transcription service already accumulates text from providers that return it during recording. Expose those updates over a recording subscription keyed by session ID. For providers that buffer until a pause or stop, check what interim results they can deliver and measure the delay to first visible text.

Anchor the preview above the mascot so the text can grow upward while the controls stay in place. The reference video shows this arrangement around [22:18](https://www.youtube.com/watch?v=5C_l4yBFeq8&t=1338s).

Render the latest provisional text as a replaceable preview so corrections can appear naturally. Discard updates for ended or superseded sessions and clear the preview on cancellation. Keep formatting and insertion on the existing finalization path.
