'use client';
import { useEffect, useRef } from 'react';

/** Hoja que sube desde abajo en el móvil y se centra en pantallas grandes. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet-in">
        <header>
          <h2>{title}</h2>
          <button type="button" className="link" onClick={onClose}>Cerrar</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
