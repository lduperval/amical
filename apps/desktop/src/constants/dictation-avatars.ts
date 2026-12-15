export const DICTATION_AVATARS = [
  "original",
  "cat",
  "dog",
  "octopus",
  "gnome",
] as const;

export type DictationAvatarId = (typeof DICTATION_AVATARS)[number];

export const DEFAULT_DICTATION_AVATAR = "original" satisfies DictationAvatarId;
