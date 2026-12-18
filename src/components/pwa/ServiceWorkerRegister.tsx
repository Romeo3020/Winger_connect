"use client";

import { useEffect } from "react";

/** Registers /sw.js in production builds only, so local development never serves stale pages. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
        // Installing is optional and the site keeps working without it, but leave a trace
        // in the browser console so a failed install can be diagnosed on the phone.
        console.warn("Winger Connect: service worker registration failed", error);
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
