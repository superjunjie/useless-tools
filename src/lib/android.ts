interface AndroidInsetsBridge {
  top: () => number;
}

declare global {
  interface Window {
    uselessAndroidInsets?: AndroidInsetsBridge;
  }
}

/**
 * Android draws the WebView behind the status bar for an immersive look.
 * The native side exposes the real status bar + cutout height (CSS env()
 * only reports the cutout on Android WebView), which we apply as a CSS var.
 */
export function syncAndroidInsets(): void {
  const root = document.documentElement;
  let top = 0;
  try {
    const value = window.uselessAndroidInsets?.top?.();
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      top = value;
    }
  } catch {
    top = 0;
  }

  if (top > 0) {
    root.style.setProperty("--android-inset-top", `${top}px`);
  } else {
    root.style.removeProperty("--android-inset-top");
  }
}

export function installAndroidInsetListeners(): () => void {
  syncAndroidInsets();
  const handleChange = () => syncAndroidInsets();
  window.addEventListener("resize", handleChange);
  window.addEventListener("orientationchange", handleChange);
  window.addEventListener("android-insets-change", handleChange);
  return () => {
    window.removeEventListener("resize", handleChange);
    window.removeEventListener("orientationchange", handleChange);
    window.removeEventListener("android-insets-change", handleChange);
  };
}
