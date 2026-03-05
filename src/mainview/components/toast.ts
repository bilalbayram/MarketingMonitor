export type ToastType = "success" | "error" | "warning" | "info";

export function showToast(message: string, type: ToastType = "info", durationMs = 3500): void {
  const container = document.getElementById("toast-container")!;
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("toast-out");
    toast.addEventListener("animationend", () => toast.remove());
  }, durationMs);
}
