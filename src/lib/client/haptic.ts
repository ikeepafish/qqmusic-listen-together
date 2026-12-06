/**
 * Subtle tactile feedback: uses `navigator.vibrate` on Android and an off-DOM
 * iOS 18+ `<input type="checkbox" switch>` click fallback when available.
 */
export function tick(): void {
  if (typeof navigator === "undefined" || typeof document === "undefined") return;
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate(12);
    return;
  }
  try {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.appendChild(input);
    label.addEventListener("click", (event) => event.stopPropagation());
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch {
    // Ignore unsupported environments
  }
}
