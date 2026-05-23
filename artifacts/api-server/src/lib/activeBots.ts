const bots: string[] = [];

export function trackBot(botId: string) {
  bots.push(botId);
}

export function getLatestBotId(): string | undefined {
  return bots[bots.length - 1];
}

export function getAllBotIds(): string[] {
  return [...bots];
}
