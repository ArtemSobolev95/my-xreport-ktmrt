'use client';
import pb from '../lib/pocketbase';
import Image from 'next/image';
import { LogOut, Palette, Check } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PALETTES, PaletteId, getPalette, getServerPalette, paletteIcon, setPalette, subscribePalette } from '../lib/palette';

// Текущая гамма (меняется в PalettePicker).
const usePalette = () => useSyncExternalStore(subscribePalette, getPalette, getServerPalette);

interface UserHeaderProps {
  children?: ReactNode;
}

export default function UserHeader({ children }: UserHeaderProps) {
  const user = pb.authStore.record;
  const palette = usePalette();

  const handleLogout = () => {
    pb.authStore.clear();
    window.location.href = '/login';
  };

  if (!user) return null;

  return (
    <div className="flex items-center justify-between w-full px-4 md:px-8 py-1 bg-zinc-900 border-b border-white/10">
      
      {/* Левая часть */}
      <div className="flex items-center gap-3">
        <Image src={paletteIcon(palette, 'icon-192.png')} alt="" width={32} height={32} className="w-8 h-8 shrink-0" priority />
        <span className="font-semibold text-white tracking-tight text-sm hidden sm:block">
          Smart Reporting
        </span>
      </div>

      {/* Правая часть */}
      <div className="flex items-center gap-4">
        
        {/* === Сюда можно передавать уведомления и кнопки === */}
        {children}

        {/* Email */}
        <div className="max-w-[160px] sm:max-w-[220px] md:max-w-[280px] truncate text-sm text-amber-400 font-medium">
          {user.email}
        </div>

        <PalettePicker />

        {/* Кнопка выхода — не должна попадать в Tab-навигацию по полям протокола */}
        <button
  onClick={handleLogout}
  tabIndex={-1}
  className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white hover:text-red-400 rounded-3xl transition-all active:scale-95 cursor-pointer"
>
  <LogOut size={18} />
  <span className="hidden sm:inline">Выйти</span>
</button>
      </div>
    </div>
  );
}

// Выбор цветовой гаммы (lib/palette.ts). Как и кнопка выхода, не попадает
// в Tab-навигацию по полям протокола.
function PalettePicker() {
  const [open, setOpen] = useState(false);
  const current = usePalette();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (id: PaletteId) => {
    setPalette(id);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        tabIndex={-1}
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-label="Цветовая гамма"
        aria-expanded={open}
        title="Цветовая гамма"
        className="flex items-center justify-center w-9 h-9 rounded-full text-zinc-400 hover:text-amber-400 transition-colors cursor-pointer"
      >
        <Palette size={18} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 z-50 w-48 rounded-xl bg-zinc-900/90 backdrop-blur-md shadow-xl p-1">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              tabIndex={-1}
              onClick={() => choose(p.id)}
              className={`flex w-full items-center gap-3 px-3 py-[6px] rounded-xl text-sm hover:bg-white/10 transition-colors cursor-pointer ${current === p.id ? 'text-amber-400' : 'text-zinc-200'}`}
            >
              <span className="w-4 h-4 rounded-full shrink-0" style={{ background: p.swatch }} />
              <span className="flex-1 text-left">{p.label}</span>
              {current === p.id && <Check size={16} className="text-amber-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
