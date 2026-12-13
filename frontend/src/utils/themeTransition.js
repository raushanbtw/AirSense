import { flushSync } from "react-dom";

export function switchTheme(apply, event) {
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Fallback: no View Transitions support, or reduced motion
  if (!document.startViewTransition || reduce) {
    if (!reduce) root.classList.add("theme-fade");
    apply();
    setTimeout(() => root.classList.remove("theme-fade"), 500);
    return;
  }

  const x = event?.clientX ?? window.innerWidth / 2;
  const y = event?.clientY ?? window.innerHeight / 2;
  const feather = 220;
  const radius =
    Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    ) +
    feather +
    50; // safety margin so no corner sliver is left

  root.style.setProperty("--tx", `${x}px`);
  root.style.setProperty("--ty", `${y}px`);
  root.style.setProperty("--tf", `${feather}px`);

  // Stop global CSS transitions from polluting the snapshots
  root.classList.add("vt-running");

  // apply() MUST change the DOM synchronously (e.g. toggle the class on <html>)
  const transition = document.startViewTransition(() => {
    flushSync(apply);
  });

  transition.ready.then(() => {
    const ease = "cubic-bezier(0.22, 1, 0.36, 1)";
    const duration = 1000;

    // Soft circle grows out of the click point
    root.animate(
      { "--tr": ["0px", `${radius}px`] },
      {
        duration,
        easing: ease,
        fill: "forwards", // keeps the mask fully open until teardown
        pseudoElement: "::view-transition-new(root)",
      }
    );

    // Old theme gently recedes
    root.animate(
      {
        filter: ["blur(0px) brightness(1)", "blur(4px) brightness(0.94)"],
        transform: ["scale(1)", "scale(0.99)"],
      },
      {
        duration,
        easing: ease,
        fill: "forwards",
        pseudoElement: "::view-transition-old(root)",
      }
    );
  });

  transition.finished.finally(() => {
    root.classList.remove("vt-running");
    root.style.removeProperty("--tx");
    root.style.removeProperty("--ty");
    root.style.removeProperty("--tf");
  });
}