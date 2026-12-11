// Motion settings shared by the whole app (spec: "Motion", all respect Reduce Motion).

/**
 * Reduce Motion follows the iPhone setting. The <html> class "reduce-motion" is the
 * single switch CSS and JS both read; in development, ?reduce forces it on for testing.
 */
export function setUpReduceMotion() {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const forced = import.meta.env.DEV && new URLSearchParams(location.search).has("reduce");
  const apply = () => document.documentElement.classList.toggle("reduce-motion", forced || media.matches);
  apply();
  media.addEventListener("change", apply);
}

export const reduceMotion = () => document.documentElement.classList.contains("reduce-motion");

/** Milliseconds for an animation, or 0 with Reduce Motion on. */
export const ms = (n: number) => (reduceMotion() ? 0 : n);

let hapticLabel: HTMLLabelElement | null = null;

/**
 * A light tap on primary actions (spec: Press). Android: the Vibration API. iPhone:
 * Safari has no Vibration API, but since iOS 18 toggling a hidden <input switch>
 * gives the system's light haptic. Call it straight from the tap, before any await.
 */
export function haptic() {
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate(8);
    return;
  }
  if (!hapticLabel) {
    const input = Object.assign(document.createElement("input"), { type: "checkbox", id: "sola-haptic" });
    input.setAttribute("switch", "");
    input.setAttribute("aria-hidden", "true");
    input.tabIndex = -1;
    input.style.display = "none";
    hapticLabel = Object.assign(document.createElement("label"), { htmlFor: "sola-haptic" });
    hapticLabel.style.display = "none";
    hapticLabel.setAttribute("aria-hidden", "true");
    document.body.append(input, hapticLabel);
  }
  hapticLabel.click();
}


