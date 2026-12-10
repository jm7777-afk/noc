const dialog = document.getElementById("action-dialog");
const title = document.getElementById("action-dialog-title");
const message = document.getElementById("action-dialog-message");
const fields = document.getElementById("action-dialog-fields");
const confirmButton = document.getElementById("action-dialog-confirm");
const cancelButton = document.getElementById("action-dialog-cancel");

function openActionDialog({ heading, description, inputs = [], confirmLabel = "Confirmar", danger = false }) {
  if (!dialog || dialog.open) throw new Error("No se pudo abrir el diálogo de confirmación.");
  title.textContent = heading;
  message.textContent = description;
  confirmButton.textContent = confirmLabel;
  confirmButton.classList.toggle("button-danger", danger);
  confirmButton.classList.toggle("button-primary", !danger);
  fields.replaceChildren();
  const form = fields.closest("form");

  for (const input of inputs) {
    const label = document.createElement("label");
    label.textContent = input.label;
    const control = input.multiline
      ? document.createElement("textarea")
      : document.createElement("input");
    control.name = input.name;
    control.value = input.value || "";
    control.maxLength = input.maxLength || 500;
    if (!input.multiline) control.type = "text";
    label.appendChild(control);
    fields.appendChild(label);
  }

  return new Promise(resolve => {
    let result = null;
    const finish = value => {
      result = value;
      dialog.close();
    };
    const onConfirm = () => {
      result = inputs.length
        ? Object.fromEntries(new FormData(form).entries())
        : true;
      dialog.close();
    };
    const onClose = () => resolve(result);
    confirmButton.onclick = onConfirm;
    cancelButton.onclick = () => finish(null);
    form.onsubmit = event => {
      event.preventDefault();
      onConfirm();
    };
    dialog.addEventListener("close", onClose, { once: true });
    dialog.showModal();
  });
}

export function confirmAction(heading, description, options = {}) {
  return openActionDialog({ heading, description, ...options }).then(Boolean);
}

export function promptValues(heading, description, inputs, options = {}) {
  return openActionDialog({ heading, description, inputs, ...options });
}
