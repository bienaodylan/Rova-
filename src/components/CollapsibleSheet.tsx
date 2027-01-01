import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appHeight } from '../lib/shell';
import { useLanguage } from '../context/LanguageContext';

interface CollapsibleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Toujours visible, même replié. */
  head: React.ReactNode;
  children: React.ReactNode;
}

const DRAG_START_PX = 6;
const FLICK_PX_PER_MS = 0.45;

/** Bloc du bas que l'on replie et déplie, au doigt ou d'un appui sur la poignée. */
export function CollapsibleSheet({ open, onOpenChange, head, children }: CollapsibleSheetProps) {
  const { t } = useLanguage();
  const topRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState({ closed: 110, open: 440 });
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; height: number; lastY: number; lastAt: number; speed: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);

  useLayoutEffect(() => {
    const measure = () => {
      const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0;
      const closed = (topRef.current?.offsetHeight ?? 94) + 16 + safe;
      setSizes({ closed, open: Math.max(closed + 120, Math.round(appHeight() * 0.5)) });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => setDragHeight(null), [open]);

  const height = dragHeight ?? (open ? sizes.open : sizes.closed);
  const clamp = (value: number) => Math.min(sizes.open, Math.max(sizes.closed, value));

  const onPointerDown = (e: React.PointerEvent) => {
    skipClick.current = false;
    drag.current = { y: e.clientY, height, lastY: e.clientY, lastAt: e.timeStamp, speed: 0, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.y) < DRAG_START_PX) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    d.speed = (e.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastAt);
    d.lastY = e.clientY;
    d.lastAt = e.timeStamp;
    setDragHeight(clamp(d.height + d.y - e.clientY));
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    skipClick.current = true;
    const end = clamp(d.height + d.y - e.clientY);
    const next = Math.abs(d.speed) > FLICK_PX_PER_MS ? d.speed < 0 : end > (sizes.open + sizes.closed) / 2;
    setDragHeight(null);
    onOpenChange(next);
  };

  return (
    <div
      style={{ height }}
      className={`relative z-10 -mt-6 w-full shrink-0 rounded-t-[28px] bg-white shadow-[0_-8px_28px_rgba(6,59,67,0.10)] overflow-hidden flex flex-col ${
        dragHeight === null ? 'transition-[height] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none' : ''
      }`}
    >
      <div
        ref={topRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          if (!skipClick.current) return;
          skipClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        className="shrink-0 px-5 touch-none select-none"
      >
        <button
          type="button"
          onClick={() => onOpenChange(!open)}
          aria-expanded={open}
          aria-label={open ? t('Replier les destinations', 'Collapse destinations') : t('Afficher les destinations', 'Show destinations')}
          className="w-full h-8 flex items-center justify-center cursor-pointer"
        >
          <span className="w-11 h-[5px] rounded-full bg-[var(--rova-ink)]/20" />
        </button>
        {head}
      </div>
      <div inert={!open && dragHeight === null} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}
