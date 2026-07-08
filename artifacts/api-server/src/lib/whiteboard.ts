import { getMeetingClientContext, getMeetingRemarks } from "./state";

export const WHITEBOARD_BASE_URL = "https://welaunch.click/?agent=gigi-avi";

// Builds the whiteboard URL with the current meeting's client_context and
// meeting_remarks attached as query params, so the ElevenLabs widget hosted
// at welaunch.click can read them via window.location.search and pass them
// through as dynamic_variables when it starts the conversation.
export function buildWhiteboardUrl(): string {
  const clientContext = getMeetingClientContext() || "none provided";
  const meetingRemarks = getMeetingRemarks() || "none provided";

  const params = new URLSearchParams({
    client_context: clientContext,
    meeting_remarks: meetingRemarks,
  });

  return `${WHITEBOARD_BASE_URL}&${params.toString()}`;
}
