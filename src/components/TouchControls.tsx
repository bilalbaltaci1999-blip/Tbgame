import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, RefreshCw, Repeat, ShieldAlert, ArrowUp, ChevronDown } from 'lucide-react';
import { TouchInputState } from '../game/types';

interface TouchControlsProps {
  touchInput: TouchInputState;
  visible: boolean;
  crouching: boolean;
  adsActive: boolean;
  sprintLockEnabled: boolean;
  fireMode?: 'auto' | 'semi';
  canToggleFireMode?: boolean;
  reloading?: boolean;
}

/**
 * Multitouch mobile FPS controls designed for Android phones & tablets.
 * Tracks individual pointerIds so moving the left joystick, looking on the right,
 * and firing/jumping/crouching work simultaneously without input lockups.
 */
export const TouchControls: React.FC<TouchControlsProps> = ({
  touchInput,
  visible,
  crouching,
  adsActive,
  fireMode = 'auto',
  canToggleFireMode = false,
  reloading = false,
}) => {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const lookPointerId = useRef<number | null>(null);
  const lastLookX = useRef(0);
  const lastLookY = useRef(0);
  const firePointerId = useRef<number | null>(null);

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [sprintLocked, setSprintLocked] = useState(false);

  // Clean up any held touch inputs if app goes to background or loses visibility
  useEffect(() => {
    const clearAll = () => {
      joyPointerId.current = null;
      lookPointerId.current = null;
      firePointerId.current = null;
      touchInput.moveX = 0;
      touchInput.moveY = 0;
      touchInput.firing = false;
      setKnobOffset({ x: 0, y: 0 });
    };
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', clearAll);
    return () => {
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', clearAll);
      clearAll();
    };
  }, [touchInput]);

  if (!visible) return null;

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnobOffset({ x: dx, y: dy });
    const nx = dx / maxR;
    const ny = -dy / maxR;
    touchInput.moveX = Math.abs(nx) < 0.08 ? 0 : nx;
    touchInput.moveY = Math.abs(ny) < 0.08 ? 0 : ny;
  };

  const safeCapture = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic/canceled pointer errors on some Android WebViews
    }
  };

  const safeRelease = (el: HTMLElement, pointerId: number) => {
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // Already released
    }
  };

  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerId.current !== null) return;
    joyPointerId.current = e.pointerId;
    safeCapture(e.currentTarget, e.pointerId);
    updateJoystick(e.clientX, e.clientY);
  };

  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoystick(e.clientX, e.clientY);
  };

  const onJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    safeRelease(e.currentTarget, e.pointerId);
    joyPointerId.current = null;
    touchInput.moveX = 0;
    touchInput.moveY = 0;
    setKnobOffset({ x: 0, y: 0 });
  };

  const onLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    lookPointerId.current = e.pointerId;
    lastLookX.current = e.clientX;
    lastLookY.current = e.clientY;
    safeCapture(e.currentTarget, e.pointerId);
  };

  const onLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lastLookX.current;
    const dy = e.clientY - lastLookY.current;
    lastLookX.current = e.clientX;
    lastLookY.current = e.clientY;
    touchInput.lookDeltaX += dx;
    touchInput.lookDeltaY += dy;
  };

  const onLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    safeRelease(e.currentTarget, e.pointerId);
    lookPointerId.current = null;
  };

  const onFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    firePointerId.current = e.pointerId;
    safeCapture(e.currentTarget, e.pointerId);
    touchInput.firing = true;
  };

  const onFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    safeRelease(e.currentTarget, e.pointerId);
    firePointerId.current = null;
    touchInput.firing = false;
  };

  const toggleSprintLock = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const next = !sprintLocked;
    setSprintLocked(next);
    touchInput.sprintLock = next;
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none safe-area-hud">
      {/* Right half transparent look pad */}
      <div
        className="absolute top-0 right-0 bottom-0 left-[38%] pointer-events-auto"
        style={{ touchAction: 'none' }}
        onPointerDown={onLookDown}
        onPointerMove={onLookMove}
        onPointerUp={onLookUp}
        onPointerCancel={onLookUp}
        onLostPointerCapture={onLookUp}
      />

      {/* Left Movement Joystick + Sprint Lock */}
      <div className="absolute left-5 bottom-16 flex flex-col items-start gap-2.5 pointer-events-none">
        <button
          type="button"
          onPointerDown={toggleSprintLock}
          className={`pointer-events-auto h-10 px-3 rounded border text-xs font-semibold tracking-wide transition-colors ${
            sprintLocked
              ? 'bg-amber-600/85 border-amber-400 text-white'
              : 'bg-[#12161b]/75 border-white/20 text-[#e4e8ec]'
          }`}
        >
          KOŞU {sprintLocked ? 'AÇIK' : 'KAPALI'}
        </button>

        <div
          ref={joyBaseRef}
          onPointerDown={onJoyDown}
          onPointerMove={onJoyMove}
          onPointerUp={onJoyUp}
          onPointerCancel={onJoyUp}
          onLostPointerCapture={onJoyUp}
          style={{ touchAction: 'none' }}
          className="pointer-events-auto relative w-28 h-28 rounded-full bg-[#12161b]/55 border border-white/25 flex items-center justify-center"
        >
          <div className="w-10 h-10 rounded-full border border-white/15" />
          <div
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
            className="absolute w-12 h-12 rounded-full bg-[#eef1f3]/80 border-2 border-amber-500/80 shadow"
          />
        </div>
      </div>

      {/* Right Side Action Cluster (all >= 48px touch targets) */}
      <div className="absolute right-5 bottom-16 flex flex-col items-end gap-3 pointer-events-none">
        <div className="flex items-center gap-2.5">
          {canToggleFireMode && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                touchInput.fireModeToggleRequested = true;
              }}
              aria-label="Atış Modu Değiştir"
              className="pointer-events-auto h-11 px-3 rounded-full bg-[#12161b]/82 border border-white/25 text-amber-300 text-[11px] font-bold tracking-wider flex items-center justify-center active:bg-amber-600/80 active:text-white"
            >
              {fireMode === 'auto' ? 'OTO' : 'TEK'}
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInput.reloadRequested = true;
            }}
            aria-label="Şarjör Değiştir"
            className={`pointer-events-auto w-12 h-12 rounded-full border text-white flex items-center justify-center transition-colors ${
              reloading
                ? 'bg-amber-600/85 border-amber-300'
                : 'bg-[#12161b]/78 border-white/25 active:bg-amber-600/80'
            }`}
          >
            <RefreshCw className="w-5 h-5" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInput.switchWeaponRequested = true;
            }}
            aria-label="Silah Değiştir"
            className="pointer-events-auto w-12 h-12 rounded-full bg-[#12161b]/78 border border-white/25 text-white flex items-center justify-center active:bg-amber-600/80"
          >
            <Repeat className="w-5 h-5" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInput.ads = !touchInput.ads;
            }}
            aria-label="Nişan Al"
            className={`pointer-events-auto w-[52px] h-[52px] rounded-full border flex items-center justify-center transition-colors ${
              adsActive
                ? 'bg-amber-600/90 border-amber-300 text-white'
                : 'bg-[#12161b]/78 border-white/25 text-white'
            }`}
          >
            <Crosshair className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-end gap-3">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInput.crouching = !touchInput.crouching;
            }}
            aria-label="Çömel"
            className={`pointer-events-auto w-12 h-12 rounded-full border flex items-center justify-center transition-colors ${
              crouching
                ? 'bg-sky-600/85 border-sky-300 text-white'
                : 'bg-[#12161b]/78 border-white/25 text-white'
            }`}
          >
            <ChevronDown className="w-5 h-5" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInput.jumpRequested = true;
            }}
            aria-label="Zıpla"
            className="pointer-events-auto w-12 h-12 rounded-full bg-[#12161b]/78 border border-white/25 text-white flex items-center justify-center active:bg-sky-600/80"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onPointerDown={onFireDown}
            onPointerUp={onFireUp}
            onPointerCancel={onFireUp}
            onLostPointerCapture={onFireUp}
            aria-label="Ateş Et"
            style={{ touchAction: 'none' }}
            className="pointer-events-auto w-20 h-20 rounded-full bg-amber-600/90 border-2 border-amber-300 text-white font-display font-bold tracking-wider text-base flex flex-col items-center justify-center active:scale-95 active:bg-amber-500 transition-transform"
          >
            <ShieldAlert className="w-6 h-6" />
            <span className="text-[11px] leading-none mt-0.5">ATEŞ</span>
          </button>
        </div>
      </div>
    </div>
  );
};
