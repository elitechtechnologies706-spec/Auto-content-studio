/**
 * Public no-login DEV routes must never publish through a real social token.
 * Keep this local preview adapter replaceable after authentication is enabled.
 */
export type LocalPublishResult = {
  platform: "facebook";
  status: "preview_only";
  message: string;
};

export function publishToFacebookPreview(input: { topic: string; generationId?: string }): LocalPublishResult {
  void input;
  return {
    platform: "facebook",
    status: "preview_only",
    message: "Preview saved locally; no external post was sent.",
  };
}
