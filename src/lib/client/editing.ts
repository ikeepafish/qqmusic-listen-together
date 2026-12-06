export function editingNow(): boolean {
  if (typeof document === "undefined") return false;
  const element = document.activeElement as HTMLElement | null;
  if (!element) return false;
  if (
    element.isContentEditable ||
    element.tagName === "TEXTAREA" ||
    element.tagName === "SELECT"
  ) {
    return true;
  }
  if (element.tagName !== "INPUT") return false;
  const type = (element as HTMLInputElement).type;
  return !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color", "image"].includes(
    type,
  );
}
