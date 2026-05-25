export type ScreenMode = "whiteboard" | "browser";

let activeBotId: string | null = null;
let latestScreenshot: Buffer | null = null;
let screenMode: ScreenMode = "whiteboard";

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

export function setScreenMode(mode: ScreenMode): void {
  console.log(`[STATE] screenMode = ${mode}`);
  screenMode = mode;
}

export function getScreenMode(): ScreenMode {
  return screenMode;
}
