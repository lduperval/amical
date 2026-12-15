import { useEffect, useRef, type RefObject } from "react";
import {
  DEFAULT_DICTATION_AVATAR,
  type DictationAvatarId,
} from "@/constants/dictation-avatars";
import original from "./dictation-avatar.png";
import cat from "./dictation-avatars/cat.svg";
import dog from "./dictation-avatars/dog.svg";
import octopus from "./dictation-avatars/octopus.svg";
import gnome from "./dictation-avatars/gnome.svg";
import "./dictation-avatar.css";

const POSE_INTERVAL_MS = 80;
const sprites: Record<DictationAvatarId, string> = {
  original,
  cat,
  dog,
  octopus,
  gnome,
};

interface DictationAvatarProps {
  avatar?: DictationAvatarId;
  levelRef?: RefObject<number>;
  duringDictation?: boolean;
  size?: 40 | 60;
}

export function DictationAvatar({
  avatar = DEFAULT_DICTATION_AVATAR,
  levelRef,
  duringDictation = false,
  size = 40,
}: DictationAvatarProps) {
  const avatarRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar || !levelRef) return;

    const updatePose = () => {
      const level = levelRef.current;
      const pose =
        level >= 0.55 ? "loud" : level >= 0.12 ? "speaking" : "quiet";
      if (avatar.dataset.pose !== pose) avatar.dataset.pose = pose;
    };
    updatePose();
    const timer = window.setInterval(updatePose, POSE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      delete avatar.dataset.pose;
    };
  }, [levelRef]);

  return (
    <span
      ref={avatarRef}
      className="dictation-avatar"
      data-during-dictation={duringDictation || undefined}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span className="dictation-avatar-body">
        <span
          className="dictation-avatar-sprite"
          style={{ backgroundImage: `url("${sprites[avatar]}")` }}
        />
      </span>
    </span>
  );
}
