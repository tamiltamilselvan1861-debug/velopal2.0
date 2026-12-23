import React from 'react';

interface GlassBackgroundProps {
  reduceEffects: boolean;
}

export const GlassBackground: React.FC<GlassBackgroundProps> = ({ reduceEffects }) => {
  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Hidden SVG filters (gooey shape layer + subtle liquid edge refraction) */}
      <svg className="absolute w-0 h-0" aria-hidden="true">
        <defs>
          <filter id="vp-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
              result="goo"
            />
            <feBlend in="SourceGraphic" in2="goo" />
          </filter>
          {!reduceEffects && (
            <filter id="vp-refract" x="-10%" y="-10%" width="120%" height="120%">
              <feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves="2" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="R" yChannelSelector="G" />
            </filter>
          )}
        </defs>
      </svg>

      {/* Base adaptive gradient canvas */}
      <div className="absolute inset-0 bg-gradient-to-br from-sky-100 via-violet-50 to-orange-50 dark:from-[#040717] dark:via-[#0b0e2e] dark:to-[#130829] transition-colors duration-500" />

      {/* Drifting fluid blobs giving glass surfaces rich color to bend */}
      <div
        className={`absolute -top-[15%] -left-[12%] w-[62vw] h-[62vw] max-w-[760px] max-h-[760px] rounded-full blur-[90px] opacity-70 dark:opacity-55 ${
          reduceEffects ? '' : 'blob-animate blob-1'
        } bg-gradient-to-br from-sky-300 via-indigo-200 to-transparent dark:from-blue-700 dark:via-indigo-600 dark:to-transparent`}
      />
      <div
        className={`absolute top-[12%] -right-[16%] w-[58vw] h-[58vw] max-w-[720px] max-h-[720px] rounded-full blur-[100px] opacity-65 dark:opacity-50 ${
          reduceEffects ? '' : 'blob-animate blob-2'
        } bg-gradient-to-bl from-fuchsia-200 via-violet-300 to-transparent dark:from-fuchsia-600 dark:via-purple-700 dark:to-transparent`}
      />
      <div
        className={`absolute bottom-[-18%] left-[8%] w-[60vw] h-[60vw] max-w-[740px] max-h-[740px] rounded-full blur-[96px] opacity-65 dark:opacity-45 ${
          reduceEffects ? '' : 'blob-animate blob-3'
        } bg-gradient-to-tr from-amber-200 via-rose-200 to-transparent dark:from-cyan-500 dark:via-blue-600 dark:to-transparent`}
      />
      <div
        className={`absolute bottom-[10%] right-[12%] w-[44vw] h-[44vw] max-w-[540px] max-h-[540px] rounded-full blur-[86px] opacity-55 dark:opacity-45 ${
          reduceEffects ? '' : 'blob-animate blob-4'
        } bg-gradient-to-tl from-white via-pink-200 to-transparent dark:from-pink-600 dark:via-violet-600 dark:to-transparent`}
      />

      {/* Fine wave highlight arc */}
      <div className="absolute inset-x-0 top-0 h-[42vh] bg-gradient-to-b from-white/50 via-transparent to-transparent dark:from-blue-500/10 dark:via-transparent dark:to-transparent" />

      {/* ~4% film grain overlay */}
      <div className="grain-overlay absolute inset-0" />
    </div>
  );
};
