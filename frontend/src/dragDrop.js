export function hasDraggedFiles(dataTransfer) {
  return [...(dataTransfer?.items || [])].some((item) => item.kind === 'file');
}

export function filesFromDrop(dataTransfer) {
  return [...(dataTransfer?.files || [])];
}

export function canAttachFiles(conversation, isLoading) {
  return Boolean(conversation && conversation.messages.length === 0 && !isLoading);
}
