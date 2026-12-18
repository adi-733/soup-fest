export const resetConfirmation = "איפוס פסטיבל המרקים תשפ״ז";

export function spoonCount(count: number) {
  return count === 1 ? "כף אחת" : count === 2 ? "שתי כפות" : `${count} כפות`;
}
