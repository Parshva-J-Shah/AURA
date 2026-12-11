import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useUiStore } from '../../design/themes';
import { useWeather } from './WeatherProvider';

interface Drop {
  x: number;
  y: number;
  len: number;
  speed: number;
  layer: 0 | 1 | 2;
  opacity: number;
}

interface Splash {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

/**
 * Living atmospheric background:
 * - Clear / Overcast: calm aurora/sky-mint atmosphere + Mumbai skyline (NO rain, NO flood water).
 * - Heavy Rain / Flood Alert: 3-layer adaptive rAF monsoon rain, splashes, glass condensation,
 *   rare soft lightning, and rising flood band at bottom edge.
 */
export const LivingBackground: React.FC = () => {
  const location = useLocation();
  const isLanding = location.pathname === '/';
  const theme = useUiStore((s) => s.theme);
  const reduceEffects = useUiStore((s) => s.reduceEffects);
  const { isRaining, isFloodAlert, rainfallMmHr } = useWeather();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mouseOffset, setMouseOffset] = useState({ x: 0, y: 0 });
  const [lightningOpacity, setLightningOpacity] = useState(0);

  // Subtle parallax only on clear/overcast landing and non-reduced motion
  useEffect(() => {
    if (reduceEffects || !isLanding) return;
    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 14;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 10;
      setMouseOffset({ x: nx, y: ny });
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [reduceEffects, isLanding]);

  // Rare, subtle monsoon lightning (24-38s interval, never > 3 flashes/s, disabled under reduced motion)
  useEffect(() => {
    if (!isRaining || reduceEffects) {
      setLightningOpacity(0);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let timeoutId: number;
    const scheduleFlash = () => {
      const delayMs = 22000 + Math.random() * 14000;
      timeoutId = window.setTimeout(() => {
        if (!document.hidden) {
          setLightningOpacity(0.08);
          window.setTimeout(() => setLightningOpacity(0), 160);
        }
        scheduleFlash();
      }, delayMs);
    };
    scheduleFlash();
    return () => window.clearTimeout(timeoutId);
  }, [isRaining, reduceEffects]);

  // Single-rAF Canvas 2D particle engine (calm drifting dust in clear mode; 3-layer rain in monsoon mode)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      reduceEffects ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (prefersReduced) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const isMobile = width < 768;
    const maxDrops = isRaining
      ? Math.round((isMobile ? 140 : 380) * (0.45 + (rainfallMmHr / 100) * 0.55))
      : isMobile
        ? 18
        : 34;

    const drops: Drop[] = Array.from({ length: maxDrops }, (_, idx) => {
      const layer = (idx % 3) as 0 | 1 | 2;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        len: isRaining ? 9 + layer * 7 : 2,
        speed: isRaining ? 6 + layer * 4.5 : 0.22 + layer * 0.12,
        layer,
        opacity: isRaining ? 0.16 + layer * 0.12 : 0.12 + layer * 0.08,
      };
    });

    const splashes: Splash[] = [];
    let lastTs = performance.now();
    let fpsAccumulator = 0;
    let frameCounter = 0;
    let activeCap = drops.length;
    let windPhase = 0;

    const onResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const draw = (now: number) => {
      if (document.hidden) {
        lastTs = now;
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dt = Math.min(50, now - lastTs);
      lastTs = now;

      // Dynamic FPS check: drop particle count if FPS dips below 40
      if (dt > 0) {
        fpsAccumulator += 1000 / dt;
        frameCounter += 1;
        if (frameCounter >= 45) {
          const avgFps = fpsAccumulator / frameCounter;
          if (avgFps < 40 && activeCap > 60) {
            activeCap = Math.max(60, Math.floor(activeCap * 0.72));
          }
          fpsAccumulator = 0;
          frameCounter = 0;
        }
      }

      ctx.clearRect(0, 0, width, height);
      windPhase += dt * 0.0005;
      const windX = isRaining ? Math.sin(windPhase) * 1.4 - 1.2 : Math.sin(windPhase) * 0.18;

      if (isRaining) {
        const strokeBase = theme === 'dark' ? '147, 197, 253' : '37, 99, 235';
        const horizonY = height - (isFloodAlert ? Math.round(height * 0.065) : 16);

        for (let i = 0; i < activeCap; i++) {
          const d = drops[i];
          const dtScale = dt / 16.67;
          d.x += windX * (0.8 + d.layer * 0.35) * dtScale;
          d.y += d.speed * dtScale;

          if (d.y > horizonY) {
            if (d.layer === 2 && splashes.length < 36 && Math.random() < 0.22) {
              splashes.push({
                x: d.x,
                y: horizonY - Math.random() * 6,
                r: 1.5,
                maxR: 6 + Math.random() * 5,
                alpha: 0.45,
              });
            }
            d.y = -20 - Math.random() * 30;
            d.x = Math.random() * (width + 120) - 60;
          }
          if (d.x < -40) d.x = width + 20;
          if (d.x > width + 40) d.x = -20;

          ctx.strokeStyle = `rgba(${strokeBase}, ${d.opacity})`;
          ctx.lineWidth = d.layer === 2 ? 1.4 : d.layer === 1 ? 1.0 : 0.7;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + windX * 1.5, d.y + d.len);
          ctx.stroke();
        }

        // Splash ripples
        for (let i = splashes.length - 1; i >= 0; i--) {
          const s = splashes[i];
          s.r += 0.35 * (dt / 16.67);
          s.alpha -= 0.018 * (dt / 16.67);
          if (s.alpha <= 0 || s.r >= s.maxR) {
            splashes.splice(i, 1);
            continue;
          }
          ctx.strokeStyle = `rgba(${strokeBase}, ${s.alpha})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(s.x, s.y, s.r * 1.8, s.r * 0.5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Calm atmosphere particles (clear / overcast) — NO rain
        const dotColor = theme === 'dark' ? '34, 211, 238' : '8, 145, 178';
        for (let i = 0; i < activeCap; i++) {
          const d = drops[i];
          const dtScale = dt / 16.67;
          d.x += windX * dtScale;
          d.y -= d.speed * 0.6 * dtScale;
          if (d.y < -10) {
            d.y = height + 10;
            d.x = Math.random() * width;
          }
          ctx.fillStyle = `rgba(${dotColor}, ${d.opacity})`;
          ctx.beginPath();
          ctx.arc(d.x, d.y, 1.3 + d.layer * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [isRaining, isFloodAlert, rainfallMmHr, theme, reduceEffects]);

  // Water band height scales smoothly 0% -> 4%..10% in floodAlert
  const floodBandHeightPct = isFloodAlert ? Math.min(10, 4.5 + (rainfallMmHr / 100) * 5.5) : 0;

  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
      {/* Ambient Aurora (dark) or Sky-Mint (light) backdrop */}
      <div
        className="absolute inset-0 transition-opacity duration-1000"
        style={{
          opacity: isLanding ? 1 : 0.45,
          background:
            theme === 'dark'
              ? isRaining
                ? 'radial-gradient(circle at 22% 18%, rgba(37, 99, 235, 0.22), transparent 52%), radial-gradient(circle at 80% 14%, rgba(34, 211, 238, 0.12), transparent 48%), linear-gradient(180deg, #050914 0%, #091426 100%)'
                : 'radial-gradient(circle at 18% 20%, rgba(34, 211, 238, 0.14), transparent 48%), radial-gradient(circle at 82% 24%, rgba(167, 139, 250, 0.14), transparent 50%), linear-gradient(180deg, #070b14 0%, #0a1222 100%)'
              : isRaining
                ? 'radial-gradient(circle at 25% 15%, rgba(59, 130, 246, 0.18), transparent 50%), linear-gradient(180deg, #dce6f5 0%, #eaf0f8 100%)'
                : 'radial-gradient(circle at 22% 18%, rgba(8, 145, 178, 0.10), transparent 45%), radial-gradient(circle at 80% 20%, rgba(16, 185, 129, 0.08), transparent 45%), linear-gradient(180deg, #eef6fa 0%, #f4f7fb 100%)',
        }}
      />

      {/* Subtle cool-blue rain colour grade only when raining */}
      {isRaining && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            background: theme === 'dark' ? 'rgba(30, 64, 175, 0.08)' : 'rgba(37, 99, 235, 0.05)',
          }}
        />
      )}

      {/* Rare subtle monsoon lightning overlay */}
      <div
        className="absolute inset-0 bg-blue-200 transition-opacity duration-150"
        style={{ opacity: lightningOpacity }}
      />

      {/* Mumbai Skyline Silhouette (Gateway of India + Bandra-Worli Sea Link + Towers) */}
      <div
        className="absolute inset-x-0 bottom-0 transition-transform duration-300 ease-out"
        style={{
          transform: reduceEffects ? undefined : `translate3d(${mouseOffset.x * 0.5}px, ${mouseOffset.y * 0.3}px, 0)`,
          opacity: isLanding ? (theme === 'dark' ? 0.55 : 0.35) : theme === 'dark' ? 0.24 : 0.14,
        }}
      >
        <svg viewBox="0 0 1440 200" preserveAspectRatio="none" className="w-full h-28 sm:h-36">
          <g fill={theme === 'dark' ? '#0c1628' : '#94a3b8'}>
            {/* Bandra-Worli Sea Link Cable-Stayed Pylon */}
            <path d="M90 190 L185 46 L202 46 L218 190 Z" />
            <path d="M50 165 Q200 145 360 165 L360 174 Q200 154 50 174 Z" />
            {/* Sea Link Cables */}
            <g stroke={theme === 'dark' ? '#22d3ee' : '#0891b2'} strokeOpacity="0.35" strokeWidth="1.2">
              <line x1="194" y1="54" x2="90" y2="165" />
              <line x1="194" y1="54" x2="128" y2="160" />
              <line x1="194" y1="54" x2="255" y2="160" />
              <line x1="194" y1="54" x2="310" y2="165" />
            </g>
            {/* Towers */}
            <rect x="380" y="96" width="38" height="104" rx="2" />
            <rect x="430" y="72" width="46" height="128" rx="2" />
            <rect x="490" y="112" width="32" height="88" rx="2" />
            <rect x="540" y="64" width="52" height="136" rx="2" />
            <rect x="610" y="102" width="40" height="98" rx="2" />
            {/* Gateway of India Arch Silhouette */}
            <path d="M720 200 L720 120 L740 120 L740 105 L796 105 L796 120 L816 120 L816 200 L788 200 L788 158 Q768 134 748 158 L748 200 Z" />
            {/* South Mumbai High-rises */}
            <rect x="860" y="88" width="44" height="112" rx="2" />
            <rect x="920" y="54" width="56" height="146" rx="2" />
            <rect x="990" y="94" width="38" height="106" rx="2" />
            <rect x="1045" y="70" width="48" height="130" rx="2" />
            <rect x="1110" y="104" width="42" height="96" rx="2" />
            <rect x="1175" y="78" width="54" height="122" rx="2" />
            <rect x="1250" y="115" width="46" height="85" rx="2" />
            <rect x="1310" y="92" width="60" height="108" rx="2" />
          </g>
          {/* Distant warm city lights + soft ambulance beacon glow */}
          <g fill={theme === 'dark' ? '#fbbf24' : '#0891b2'} opacity="0.55">
            <rect x="444" y="88" width="4" height="4" />
            <rect x="458" y="104" width="4" height="4" />
            <rect x="556" y="82" width="4" height="4" />
            <rect x="942" y="74" width="4" height="4" />
            <rect x="954" y="98" width="4" height="4" />
            <rect x="1194" y="96" width="4" height="4" />
          </g>
          <circle cx="235" cy="158" r="3" fill="#ff3d57" opacity={isRaining ? 0.75 : 0.45} />
        </svg>
      </div>

      {/* Canvas 2D rain / atmospheric particles */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />

      {/* Rising Flood Water Band (ONLY in floodAlert, never blocks controls) */}
      <div
        className="absolute inset-x-0 bottom-0 transition-all duration-1000 ease-out overflow-hidden"
        style={{
          height: `${floodBandHeightPct}%`,
          opacity: isFloodAlert ? 1 : 0,
        }}
      >
        <svg viewBox="0 0 1200 100" preserveAspectRatio="none" className="w-full h-full">
          <path
            d="M0 32 Q 150 6 300 32 T 600 32 T 900 32 T 1200 32 L 1200 100 L 0 100 Z"
            fill={theme === 'dark' ? 'rgba(59, 130, 246, 0.28)' : 'rgba(37, 99, 235, 0.24)'}
          >
            {!reduceEffects && (
              <animate
                attributeName="d"
                dur="4.5s"
                repeatCount="indefinite"
                values="
                  M0 32 Q 150 6 300 32 T 600 32 T 900 32 T 1200 32 L 1200 100 L 0 100 Z;
                  M0 24 Q 150 48 300 24 T 600 24 T 900 24 T 1200 24 L 1200 100 L 0 100 Z;
                  M0 32 Q 150 6 300 32 T 600 32 T 900 32 T 1200 32 L 1200 100 L 0 100 Z
                "
              />
            )}
          </path>
        </svg>
      </div>
    </div>
  );
};
