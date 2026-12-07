/**
 * Validación de formularios en inglés (los forms llevan `novalidate`).
 * - Marca el control con aria-invalid y lo enlaza al mensaje con aria-describedby.
 * - Enfoca el primer campo con error.
 */

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const ERROR_ATTR = "data-error-for";
let counter = 0;

/** Clave única por control (los nombres se repiten entre las pestañas Clients/Talent). */
function key(control: Control): string {
  control.dataset.errorKey ||= `field-${++counter}`;
  return control.dataset.errorKey;
}

function message(control: Control): string {
  const { validity } = control;
  if (validity.valueMissing) {
    if (control instanceof HTMLInputElement && control.type === "checkbox") {
      return control.dataset.requiredMessage || "Please tick this box to continue.";
    }
    return "This field is required.";
  }
  if (validity.typeMismatch) {
    if (control.type === "email") return "Enter a valid email address.";
    if (control.type === "url") return "Enter a valid URL, including https://.";
  }
  if (validity.tooShort) return "This entry is too short.";
  if (validity.tooLong) return "This entry is too long.";
  if (validity.patternMismatch) return "Check the format of this entry.";
  return "This entry is not valid.";
}

function errorElement(control: Control, create: boolean): HTMLElement | null {
  const id = `${key(control)}-error`;
  const container = control.closest<HTMLElement>("[data-field]") ?? control.closest("label") ?? control.parentElement;
  let el = container?.querySelector<HTMLElement>(`[${ERROR_ATTR}="${key(control)}"]`) ?? null;
  if (!el && create && container) {
    el = document.createElement("p");
    el.className = "form-error bull-5-mono bull-5-mono--sm";
    el.setAttribute(ERROR_ATTR, key(control));
    el.id = id;
    container.append(el);
  }
  return el;
}

function clearError(control: Control) {
  control.removeAttribute("aria-invalid");
  const el = errorElement(control, false);
  if (el) {
    const describedBy = (control.getAttribute("aria-describedby") ?? "").split(" ").filter((t) => t && t !== el.id);
    if (describedBy.length) control.setAttribute("aria-describedby", describedBy.join(" "));
    else control.removeAttribute("aria-describedby");
    el.remove();
  }
}

function showError(control: Control) {
  const el = errorElement(control, true);
  if (!el) return;
  el.textContent = message(control);
  control.setAttribute("aria-invalid", "true");
  const tokens = new Set((control.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean));
  tokens.add(el.id);
  control.setAttribute("aria-describedby", [...tokens].join(" "));
}

/** Valida el formulario; devuelve true si es válido. Enfoca el primer error. */
export function validateForm(form: HTMLFormElement): boolean {
  const controls = Array.from(form.elements).filter(
    (el): el is Control =>
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) &&
      el.type !== "hidden" &&
      el.type !== "submit" &&
      el.willValidate,
  );

  let first: Control | null = null;
  for (const control of controls) {
    // Valida con trim para que "   " cuente como vacío en los obligatorios.
    const blank =
      control.required && !(control instanceof HTMLInputElement && control.type === "checkbox") && control.value.trim() === "";
    if (blank) control.value = "";
    clearError(control);
    if (!control.checkValidity()) {
      showError(control);
      first ??= control;
    }
  }

  first?.focus();
  return !first;
}

/** Quita el error de un campo en cuanto el usuario lo corrige. */
export function bindFormValidation(form: HTMLFormElement) {
  form.noValidate = true;
  const onChange = (event: Event) => {
    const target = event.target;
    if (
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) &&
      target.getAttribute("aria-invalid") === "true" &&
      target.checkValidity()
    ) {
      clearError(target);
    }
  };
  form.addEventListener("input", onChange);
  form.addEventListener("change", onChange);
}
