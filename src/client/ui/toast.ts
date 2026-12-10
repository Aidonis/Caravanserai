export interface HospitalityToast {
  show(label: string): void;
  hide(): void;
  destroy(): void;
}

/**
 * A calm lower-middle hospitality line (Spec #22 §8). It stays present-tense,
 * never counts anything, and remains readable while the HUD is hidden.
 */
export function createHospitalityToast(container: HTMLElement): HospitalityToast {
  const toast = document.createElement("div");
  toast.className = "hospitality-toast";
  toast.dataset.testid = "hospitality-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.hidden = true;
  container.appendChild(toast);

  let hideTimer = 0;

  const hide = () => {
    window.clearTimeout(hideTimer);
    toast.classList.remove("is-visible");
    toast.hidden = true;
  };

  return {
    show(label) {
      window.clearTimeout(hideTimer);
      toast.textContent = label;
      toast.hidden = false;
      toast.classList.remove("is-visible");
      void toast.offsetWidth;
      toast.classList.add("is-visible");
      hideTimer = window.setTimeout(hide, 2_400);
    },
    hide,
    destroy() {
      window.clearTimeout(hideTimer);
      toast.remove();
    },
  };
}
