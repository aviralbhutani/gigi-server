let activeBotId: string | null = null;
let latestScreenshot: Buffer | null = null;
let meetingDomain: string | null = null;
let meetingParticipants: string[] = [];
let meetingClientContext: string = "";
let meetingRemarks: string = "";

export function setActiveBotId(id: string | null): void {
  console.log(`[STATE] activeBotId = ${id ?? "null"}`);
  activeBotId = id;
}

export function getActiveBotId(): string | null {
  return activeBotId;
}

export function setLatestScreenshot(buf: Buffer): void {
  latestScreenshot = buf;
}

export function getLatestScreenshot(): Buffer | null {
  return latestScreenshot;
}

export function setMeetingDomain(domain: string | null): void {
  console.log(`[STATE] meetingDomain = ${domain ?? "null"}`);
  meetingDomain = domain;
}

export function getMeetingDomain(): string | null {
  return meetingDomain;
}

export function addMeetingParticipant(name: string): void {
  if (name && !meetingParticipants.includes(name)) {
    meetingParticipants.push(name);
    console.log(`[STATE] participants = [${meetingParticipants.join(", ")}]`);
  }
}

export function getMeetingParticipants(): string[] {
  return meetingParticipants;
}

export function setMeetingClientContext(context: string): void {
  meetingClientContext = context;
  console.log(`[STATE] meetingClientContext = ${context || "(empty)"}`);
}

export function getMeetingClientContext(): string {
  return meetingClientContext;
}

export function setMeetingRemarks(remarks: string): void {
  meetingRemarks = remarks;
  console.log(`[STATE] meetingRemarks = ${remarks || "(empty)"}`);
}

export function getMeetingRemarks(): string {
  return meetingRemarks;
}

export function clearMeetingContext(): void {
  meetingDomain = null;
  meetingParticipants = [];
  meetingClientContext = "";
  meetingRemarks = "";
  console.log("[STATE] meeting context cleared");
}
