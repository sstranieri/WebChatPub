// Bandera de país por código ISO-2. Usa imágenes de flagcdn (no emoji: los emoji
// de bandera no renderizan en Windows). Escala con el tamaño de texto (h-[1em]).
export function Flag({ code, className = "" }: { code?: string; className?: string }) {
  if (!code || !/^[a-z]{2}$/.test(code)) return null; // solo códigos ISO-2 válidos
  return (
    // eslint-disable-next-line @next/next/no-img-element -- bandera chica externa; next/image es excesivo acá
    <img
      src={`https://flagcdn.com/w40/${code}.png`}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      className={"inline-block h-[1em] w-auto rounded-[2px] object-cover shrink-0 " + className}
    />
  );
}
