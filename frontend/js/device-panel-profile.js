import { confirmAction } from "./app-dialog.js?v=1";

export function createDevicePanelProfileEditor({
  form,
  sectionLabelInput,
  sectionPortsSelect,
  sectionsContainer,
  resetButton,
  updateProfile,
  deleteProfile,
  afterChange,
  toast,
}) {
  let node = null;
  let ports = [];
  let sections = [];

  function render() {
    const profile = node?.meta?.panel_profile || {};
    const assigned = new Set(sections.flatMap(section => section.port_keys));
    const options = ports
      .filter(port => !assigned.has(port.port_key))
      .map(port => {
        const option = document.createElement("option");
        option.value = port.port_key;
        option.textContent = port.alias || port.label;
        return option;
      });
    sectionPortsSelect.replaceChildren(...options);
    sectionsContainer.replaceChildren();
    sections.forEach((section, index) => {
      const card = document.createElement("div");
      card.className = "device-profile-section";
      const heading = document.createElement("strong");
      heading.textContent = section.label;
      const labels = section.port_keys.map(key => {
        const port = ports.find(item => item.port_key === key);
        return port?.alias || port?.label || key;
      });
      const portLabels = document.createElement("span");
      portLabels.textContent = labels.join(" · ");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Quitar grupo";
      remove.addEventListener("click", () => {
        sections.splice(index, 1);
        render();
      });
      card.append(heading, portLabels, remove);
      sectionsContainer.appendChild(card);
    });
    resetButton.disabled = !profile.sections?.length;
  }

  function setDevice(nextNode, nextPorts) {
    node = nextNode;
    ports = nextPorts;
    const profile = node.meta?.panel_profile || {};
    sections = (profile.sections || []).map(section => ({
      label: section.label,
      port_keys: [...section.port_keys],
    }));
    for (const field of form.elements) {
      if (field.name) field.value = profile[field.name] || "";
    }
    render();
  }

  function addSection() {
    const label = sectionLabelInput.value.trim();
    const portKeys = [...sectionPortsSelect.selectedOptions].map(option => option.value);
    if (!node || !label || !portKeys.length) {
      toast("Indica un nombre de grupo y selecciona al menos un puerto existente.");
      return;
    }
    if (sections.some(section => section.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      toast("Ya existe un grupo con ese nombre.");
      return;
    }
    const knownPortKeys = new Set(ports.map(port => port.port_key));
    if (portKeys.some(key => !knownPortKeys.has(key))) {
      toast("El grupo contiene un puerto que ya no está disponible. Actualiza la lista.");
      return;
    }
    sections.push({ label, port_keys: portKeys });
    sectionLabelInput.value = "";
    render();
  }

  async function save(event) {
    event.preventDefault();
    if (!node) return;
    if (!sections.length) {
      toast("Agrega al menos un grupo con puertos existentes antes de guardar el perfil.");
      return;
    }
    const profile = Object.fromEntries(new FormData(form).entries());
    profile.sections = sections.map(section => ({
      label: section.label,
      port_keys: [...section.port_keys],
    }));
    try {
      const updated = await updateProfile(node, profile);
      await afterChange(updated, `Perfil frontal guardado para ${updated.external_id}`);
    } catch (error) {
      console.error(error);
      toast(`No se pudo guardar el perfil frontal: ${error.message}`, 5000);
    }
  }

  async function remove() {
    if (!node?.meta?.panel_profile) return;
    if (!await confirmAction(
      "Quitar perfil frontal personalizado",
      `Se quitarán los grupos de puertos de ${node.external_id}. Los puertos y sus datos no se eliminarán.`,
      { confirmLabel: "Quitar perfil", danger: true },
    )) return;
    try {
      const updated = await deleteProfile(node);
      await afterChange(updated, `Perfil frontal quitado de ${updated.external_id}`);
    } catch (error) {
      console.error(error);
      toast(`No se pudo quitar el perfil frontal: ${error.message}`, 5000);
    }
  }

  form.addEventListener("submit", save);
  return { setDevice, addSection, remove };
}
