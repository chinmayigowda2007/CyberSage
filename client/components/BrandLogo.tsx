import React, { useState } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  showTagline?: boolean;
}

export function BrandLogo({ size = 'md', showText = true, showTagline = false }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-14 w-14' : 'h-9 w-9';

  return (
    <div className="flex items-center gap-3 min-w-0">
      {!imgFailed && (
        <img
          src="/assets/aistudio/CyberSage.logo_20696406.png"
          alt="CyberSage Logo"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${dims} object-contain rounded-lg shrink-0 bg-[#0B0E14] p-0.5`}
        />
      )}
      {showText && (
        <div className="min-w-0">
          <div className="font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap truncate text-base">
            CyberSage
          </div>
          {showTagline && (
            <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
              Find risks. Understand threats. Build safer code.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
