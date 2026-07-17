"use client";
import { useEffect, useState } from "react";
import { SunIcon, MoonIcon } from "./icons";

// Lee el tema actual del cliente: el override manual (data-theme) gana; si no,
// sigue al sistema. matchMedia se accede con ?. por si el entorno no lo trae (jsdom).
function currentIsDark(): boolean {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr === "dark";
  return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
}

// Switch estilo iOS para alternar claro/oscuro. Persiste en localStorage; el
// layout aplica el tema guardado antes de pintar (sin parpadeo). Si nunca se
// eligió, sigue el tema del sistema.
export function ThemeToggle() {
  const [isDark, setIsDark] = useState<boolean | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura del tema del cliente al montar
    setIsDark(currentIsDark());
  }, []);

  function toggle() {
    const next = isDark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* sin storage: el cambio vale para esta sesión igual */
    }
    setIsDark(!isDark);
  }

  // Placeholder del mismo tamaño hasta montar, para no romper la hidratación.
  if (isDark === null) return <span className="inline-block h-8 w-14 shrink-0" aria-hidden="true" />;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      onClick={toggle}
      className={
        "relative inline-flex h-8 w-14 shrink-0 items-center rounded-full cursor-pointer transition-colors duration-200 " +
        (isDark ? "bg-primary" : "bg-stone-300")
      }
    >
      <span
        className={
          "grid place-items-center size-6 rounded-full bg-white shadow-md transition-transform duration-200 " +
          (isDark ? "translate-x-[28px]" : "translate-x-1")
        }
      >
        {isDark ? (
          <MoonIcon className="size-3.5 text-slate-600" />
        ) : (
          <SunIcon className="size-3.5 text-amber-500" />
        )}
      </span>
    </button>
  );
}
