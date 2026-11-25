"use client";

import { useEffect, useRef } from "react";
import NovaLogo from "@/components/nova-logo";
import styles from "./nova-emblem.module.css";

/** Decorative, route-local enhancement. The SVG is also the server-rendered fallback. */
export default function NovaEmblem() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const host = canvasRef.current;
    if (!stage || !host) return;

    const motion = window.matchMedia(
      "(min-width: 768px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
    );
    let inView = false;
    let cancelPending: (() => void) | undefined;
    let disposeScene: (() => void) | undefined;

    const reset = () => {
      cancelPending?.();
      cancelPending = undefined;
      disposeScene?.();
      disposeScene = undefined;
      delete stage.dataset.ready;
    };

    const sync = () => {
      if (!motion.matches || document.hidden || !inView) {
        reset();
        return;
      }
      if (cancelPending || disposeScene) return;

      let cancelled = false;
      const load = async () => {
        try {
          const { createNovaEmblem } = await import("./nova-emblem-scene");
          // A route change or motion preference may arrive while the chunk loads.
          if (cancelled) return;
          disposeScene = createNovaEmblem(host, stage.closest("main") ?? stage, reset);
          stage.dataset.ready = "true";
        } catch {
          // WebGL is optional: unavailable contexts or a failed chunk keep the SVG.
          reset();
        } finally {
          if (!cancelled) cancelPending = undefined;
        }
      };

      // Keep initial page paint and hydration ahead of the optional WebGL chunk.
      if ("requestIdleCallback" in window) {
        const id = window.requestIdleCallback(() => void load(), { timeout: 2000 });
        cancelPending = () => {
          cancelled = true;
          window.cancelIdleCallback(id);
        };
      } else {
        const id = setTimeout(() => void load(), 500);
        cancelPending = () => {
          cancelled = true;
          clearTimeout(id);
        };
      }
    };

    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(stage);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);

    return () => {
      observer.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      reset();
    };
  }, []);

  return (
    <div ref={stageRef} className={styles.stage} aria-hidden="true">
      <div className={styles.halo} />
      <div className={styles.fallback}>
        <NovaLogo size={124} className={styles.logo} />
      </div>
      <div ref={canvasRef} className={styles.canvas} />
      <div className={styles.shadow} />
    </div>
  );
}
