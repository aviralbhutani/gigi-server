const activeConversations = new Map<string, string>();

export function registerConversation(botId: string, conversationId: string) {
  activeConversations.set(botId, conversationId);
}

export function getConversationId(botId: string): string | undefined {
  return activeConversations.get(botId);
}

export function getAnyConversationId(): string | undefined {
  return activeConversations.values().next().value;
}

export function removeConversation(botId: string) {
  activeConversations.delete(botId);
}
