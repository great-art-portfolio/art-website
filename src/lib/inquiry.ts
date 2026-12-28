/** Count Unicode code points so an emoji doesn't cost two places. */
export const MESSAGE_LIMIT = 2000;

export function messageLength(message: string): number {
  let count = 0;
  for (const _char of message) count++;
  return count;
}
