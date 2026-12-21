import { Download } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111915] bg-white border border-[#D4D9D2] rounded-lg hover:bg-[#ECEFEA] transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        Install app
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111915] bg-white border border-[#D4D9D2] rounded-lg hover:bg-[#ECEFEA] transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Add to Home
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-xl bg-white p-6 border border-[#E1E4DF]">
              <h3 id="ios-install-title" className="text-base font-semibold text-[#111915]">
                Install Krikbuzz Live
              </h3>
              <p className="mt-2 text-sm text-[#526059] leading-relaxed">
                Tap the <strong>Share</strong> icon in Safari, then choose{' '}
                <strong>Add to Home Screen</strong> for instant match access and offline scorecard support.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#0E1F19] py-2.5 text-sm font-medium text-white hover:bg-[#162E25] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
