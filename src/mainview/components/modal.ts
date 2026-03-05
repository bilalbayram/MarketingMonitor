export function showModal(opts: {
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  danger?: boolean;
}): void {
  const overlay = document.getElementById("modal-overlay")!;
  const modal = document.getElementById("modal")!;

  modal.innerHTML = `
    <div class="modal-title">${opts.title}</div>
    <div class="modal-body">${opts.body}</div>
    <div class="modal-actions">
      <button class="btn btn-secondary" id="modal-cancel">${opts.cancelLabel || "Cancel"}</button>
      <button class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" id="modal-confirm">${opts.confirmLabel || "Confirm"}</button>
    </div>
  `;

  overlay.style.display = "flex";

  const close = () => {
    overlay.style.display = "none";
  };

  document.getElementById("modal-cancel")!.addEventListener("click", () => {
    close();
    opts.onCancel?.();
  });

  document.getElementById("modal-confirm")!.addEventListener("click", () => {
    close();
    opts.onConfirm();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      close();
      opts.onCancel?.();
    }
  });
}

export function showInputModal(opts: {
  title: string;
  label: string;
  placeholder?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
}): void {
  const overlay = document.getElementById("modal-overlay")!;
  const modal = document.getElementById("modal")!;

  modal.innerHTML = `
    <div class="modal-title">${opts.title}</div>
    <div class="modal-body">
      <div class="form-row">
        <label class="form-label">${opts.label}</label>
        <input class="form-input" id="modal-input" placeholder="${opts.placeholder || ""}" autofocus />
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-secondary" id="modal-cancel">Cancel</button>
      <button class="btn btn-primary" id="modal-confirm">${opts.confirmLabel || "Save"}</button>
    </div>
  `;

  overlay.style.display = "flex";
  const input = document.getElementById("modal-input") as HTMLInputElement;
  setTimeout(() => input.focus(), 50);

  const close = () => {
    overlay.style.display = "none";
  };

  document.getElementById("modal-cancel")!.addEventListener("click", close);
  document.getElementById("modal-confirm")!.addEventListener("click", () => {
    const val = input.value.trim();
    if (val) {
      close();
      opts.onConfirm(val);
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const val = input.value.trim();
      if (val) {
        close();
        opts.onConfirm(val);
      }
    }
    if (e.key === "Escape") close();
  });
}
