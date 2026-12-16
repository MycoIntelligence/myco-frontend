export type BuddyAnimationState =
  | "idle"
  | "greeting"
  | "curious"
  | "thinking"
  | "responding"
  | "happy"
  | "sleeping"
  | "error";

export type BuddySource = {
  title: string;
  href: string;
};

export type BuddyMessageStatus = "ANSWERED" | "UNKNOWN" | "CLARIFICATION_NEEDED";

export type BuddyMessageItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: BuddyMessageStatus;
  sources?: BuddySource[];
  error?: boolean;
  retryQuestion?: string;
};

export type BuddySuggestion = {
  label: string;
  prompt: string;
};

/**
 * Replacement contract for swapping the SVG + Motion mascot with a Rive (.riv) state machine.
 * When a Rive asset is available and `@rive-app/react-canvas` is installed, pass `riveSrc` and
 * bind `state` to the Rive State Machine's `buddyState` input.
 */
export type BuddyMascotDriverProps = {
  state: BuddyAnimationState;
  size?: "sm" | "md" | "lg";
  className?: string;
  riveSrc?: string;
  riveStateMachine?: string;
};
