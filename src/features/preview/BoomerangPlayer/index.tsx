import { useEffect, useRef, useState, useCallback } from 'react';
import { Play, Pause, Download, Film, Sparkles, Check, RefreshCw, Smartphone, Layers } from 'lucide-react';
import type { Template } from '@/types';
import { sound } from '@/features/common/sound';
import { API_INDEX } from '@/config/api';
import {
  generateStripBoomerangFrames,
  generateStoryBoomerangFrames,
  encodeGifFromFrames,
  encodeVideoFromFrames,
} from '../boomerang';

interface Props {
  template: Template;
  photos: string[];
  bursts: string[][];
}

type BoomerangMode = 'strip' | 'story';

export function BoomerangPlayer({ template, photos, bursts }: Props) {
  const [mode, setMode] = useState<BoomerangMode>('strip');
  const [speed, setSpeed] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);

  const [frames, setFrames] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isGeneratingFrames, setIsGeneratingFrames] = useState<boolean>(true);

  // Status Download / Export
  const [exportingType, setExportingType] = useState<'gif' | 'video' | null>(null);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  // Timer loop playback
  const timerRef = useRef<number | null>(null);

  // Muat / render frame boomerang saat mode atau data berubah
  useEffect(() => {
    let cancelled = false;
    setIsGeneratingFrames(true);
    setCurrentIndex(0);

    (async () => {
      try {
        let f: string[] = [];
        if (mode === 'strip') {
          f = await generateStripBoomerangFrames(template, bursts, photos);
        } else {
          f = generateStoryBoomerangFrames(bursts, photos);
        }
        if (!cancelled) {
          setFrames(f);
          setIsGeneratingFrames(false);
        }
      } catch (err) {
        console.error('Gagal membuat frame boomerang:', err);
        if (!cancelled) {
          setFrames(photos);
          setIsGeneratingFrames(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, template, bursts, photos]);

  // Playback Loop
  useEffect(() => {
    if (!isPlaying || frames.length <= 1) return;

    const baseInterval = 90; // ~11 fps base
    const interval = Math.round(baseInterval / speed);

    const tick = () => {
      setCurrentIndex((prev) => (prev + 1) % frames.length);
      timerRef.current = window.setTimeout(tick, interval);
    };

    timerRef.current = window.setTimeout(tick, interval);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isPlaying, frames.length, speed]);

  const togglePlay = () => {
    sound.click();
    setIsPlaying((v) => !v);
  };

  const handleDownloadGif = async () => {
    if (frames.length === 0 || exportingType) return;
    sound.click();
    setExportingType('gif');
    setExportProgress(10);
    setExportSuccess(null);

    try {
      const delay = Math.round(80 / speed);
      const blob = await encodeGifFromFrames(frames, 720, delay, (p) => {
        setExportProgress(p);
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `photobooth-${mode}-${Date.now()}.gif`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);

      // Simpan juga ke server / admin panel secara otomatis di background
      try {
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;
          let customerName = '';
          try { customerName = sessionStorage.getItem('pb_customer_name') || ''; } catch {}
          fetch(`${API_INDEX}/Photos/save_boomerang`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              template_slug: template.id,
              customer_name: customerName,
              boomerang_gif: base64,
              boomerang_bursts: bursts,
            }),
          }).catch((e) => console.warn('Background save boomerang:', e));
        };
        reader.readAsDataURL(blob);
      } catch (saveErr) {
        console.warn('Background save boomerang error:', saveErr);
      }

      setExportSuccess('GIF berhasil diunduh!');
      setTimeout(() => setExportSuccess(null), 3500);
    } catch (err) {
      alert('Gagal membuat file GIF: ' + String(err));
    } finally {
      setExportingType(null);
    }
  };

  const handleDownloadVideo = async () => {
    if (frames.length === 0 || exportingType) return;
    sound.click();
    setExportingType('video');
    setExportProgress(10);
    setExportSuccess(null);

    try {
      const fps = Math.round(14 * speed);
      const { blob, ext } = await encodeVideoFromFrames(frames, 1080, fps, 2, (p) => {
        setExportProgress(p);
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `photobooth-${mode}-${Date.now()}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);

      setExportSuccess(`Video (.${ext}) berhasil diunduh!`);
      setTimeout(() => setExportSuccess(null), 3500);
    } catch (err) {
      alert('Gagal membuat video: ' + String(err));
    } finally {
      setExportingType(null);
    }
  };

  const currentFrameUrl = frames[currentIndex] || frames[0] || photos[0];

  return (
    <div className="flex flex-col items-center gap-5 w-full max-w-xl">
      {/* Mode Switcher */}
      <div className="flex items-center gap-2 rounded-2xl bg-black/40 p-1.5 shadow-lg backdrop-blur">
        <button
          onClick={() => {
            sound.click();
            setMode('strip');
          }}
          className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
            mode === 'strip'
              ? 'bg-white text-[#0b4a9e] shadow-md'
              : 'text-white/70 hover:text-white'
          }`}
        >
          <Layers size={14} /> Live Photo Strip
        </button>
        <button
          onClick={() => {
            sound.click();
            setMode('story');
          }}
          className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all ${
            mode === 'story'
              ? 'bg-white text-[#0b4a9e] shadow-md'
              : 'text-white/70 hover:text-white'
          }`}
        >
          <Smartphone size={14} /> Story Mode (IG)
        </button>
      </div>

      {/* Screen Frame / Preview Player */}
      <div className="relative flex items-center justify-center rounded-3xl border-[6px] border-white bg-neutral-900 p-3 shadow-[0_10px_0_rgba(0,20,60,0.35),0_20px_50px_rgba(0,20,60,0.45)] overflow-hidden">
        {/* Frame / Corner Accents */}
        {['left-2 top-2 border-l-4 border-t-4 rounded-tl-lg', 'right-2 top-2 border-r-4 border-t-4 rounded-tr-lg', 'bottom-2 left-2 border-b-4 border-l-4 rounded-bl-lg', 'bottom-2 right-2 border-b-4 border-r-4 rounded-br-lg'].map((c) => (
          <span key={c} className={`pointer-events-none absolute h-6 w-6 border-sky-400/70 z-20 ${c}`} />
        ))}

        {isGeneratingFrames ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 px-12 text-center" style={{ minWidth: 280, minHeight: 380 }}>
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-pink-400 border-t-white" />
            <p className="text-xs font-bold text-white tracking-wide">Merangkai Boomerang...</p>
          </div>
        ) : (
          <div className="relative select-none flex items-center justify-center">
            {currentFrameUrl && (
              <img
                src={currentFrameUrl}
                alt="Boomerang frame"
                draggable={false}
                className="block rounded-xl object-contain shadow-2xl transition-all"
                style={{ maxHeight: 'min(68vh, 620px)', minHeight: 280 }}
              />
            )}

            {/* Badge Boomerang Looping */}
            <div className="absolute top-4 left-4 z-20 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-[10px] font-bold tracking-wider text-white backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-pink-500 animate-ping" />
              <span>BOOMERANG</span>
            </div>

            {/* Frame Counter */}
            <div className="absolute bottom-4 right-4 z-20 rounded-md bg-black/60 px-2 py-0.5 text-[10px] font-mono text-white/90 backdrop-blur">
              {currentIndex + 1} / {frames.length}
            </div>
          </div>
        )}
      </div>

      {/* Player Controls Bar */}
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-black/40 px-5 py-3 shadow-lg backdrop-blur">
        {/* Play / Pause */}
        <button
          onClick={togglePlay}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#0b4a9e] shadow hover:scale-105 active:scale-95 transition-all"
          title={isPlaying ? 'Jeda' : 'Putar'}
        >
          {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>

        {/* Speed Controls */}
        <div className="flex items-center gap-1 rounded-full bg-white/10 p-1">
          {[
            { label: '0.7x', val: 0.7 },
            { label: '1.0x', val: 1.0 },
            { label: '1.4x', val: 1.4 },
          ].map((s) => (
            <button
              key={s.label}
              onClick={() => {
                sound.click();
                setSpeed(s.val);
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-all ${
                speed === s.val
                  ? 'bg-sky-400 text-white shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Export & Download Buttons */}
      <div className="flex flex-col sm:flex-row items-center gap-3 w-full max-w-md">
        {/* Download GIF Button */}
        <button
          onClick={handleDownloadGif}
          disabled={isGeneratingFrames || exportingType !== null}
          className="flex-1 w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 px-5 py-3.5 text-xs font-bold text-white shadow-[0_4px_0_rgba(150,20,60,0.4)] hover:brightness-110 active:translate-y-0.5 disabled:opacity-40 transition-all cursor-pointer"
        >
          {exportingType === 'gif' ? (
            <>
              <RefreshCw size={16} className="animate-spin" />
              <span>Membuat GIF ({exportProgress}%)...</span>
            </>
          ) : (
            <>
              <Sparkles size={16} />
              <span>Download Animated GIF</span>
            </>
          )}
        </button>

        {/* Download Video Button */}
        <button
          onClick={handleDownloadVideo}
          disabled={isGeneratingFrames || exportingType !== null}
          className="flex-1 w-full flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3.5 text-xs font-bold text-[#0b4a9e] shadow-[0_4px_0_rgba(0,20,60,0.35)] hover:bg-sky-50 active:translate-y-0.5 disabled:opacity-40 transition-all cursor-pointer"
        >
          {exportingType === 'video' ? (
            <>
              <RefreshCw size={16} className="animate-spin" />
              <span>Membuat Video ({exportProgress}%)...</span>
            </>
          ) : (
            <>
              <Film size={16} />
              <span>Download Video (MP4)</span>
            </>
          )}
        </button>
      </div>

      {/* Notification Success */}
      {exportSuccess && (
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/90 px-4 py-1.5 text-xs font-bold text-white shadow-lg animate-bounce">
          <Check size={14} strokeWidth={3} /> {exportSuccess}
        </div>
      )}
    </div>
  );
}
