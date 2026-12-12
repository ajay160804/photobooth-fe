import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Download, RotateCcw, RotateCw, Images, Check, Printer, Camera, Aperture, Focus, Zap, Sparkles, PenTool, Highlighter, Eraser, Trash2, Edit3 } from 'lucide-react';
import type { Template } from '@/types';
import { allTemplates } from '@/features/template/templates';
import { fetchTemplates } from '@/features/template/api';
import { renderTemplate } from '@/features/template/canvasRenderer';
import { sound } from '@/features/common/sound';
import { API_INDEX } from '@/config/api';
import { TemplatePreview } from '@/features/template/TemplatePreview';
import { buildPrintSheet, printSheet } from './printSheet';
import { QRCodeSVG } from 'qrcode.react';
import { BoomerangPlayer } from '../BoomerangPlayer';
import { generateStripBoomerangFrames, encodeGifFromFrames, encodeVideoFromFrames } from '../boomerang';
import { DoodleCanvas, type DoodleCanvasHandle, DOODLE_COLORS, DOODLE_SIZES, type ToolType } from '../DoodleCanvas/DoodleCanvas';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

interface StickerItem { id: number; name: string; url: string }
interface PlacedSticker { uid: string; src: string; x: number; y: number; w: number; ratio: number; rotation: number }

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Gabungkan stiker, coretan doodle, dan watermark event ke hasil template. */
async function composeWithStickers(
  base: string,
  placed: PlacedSticker[],
  doodleCanvas?: HTMLCanvasElement | null,
  watermarkText?: string | null
): Promise<string> {
  const baseImg = await loadImg(base);
  const canvas = document.createElement('canvas');
  canvas.width = baseImg.naturalWidth;
  canvas.height = baseImg.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(baseImg, 0, 0);

  // 1. Gambar Stiker
  for (const s of placed) {
    const im = await loadImg(s.src);
    const w = s.w * canvas.width;
    const h = w * s.ratio;
    ctx.save();
    ctx.translate(s.x * canvas.width, s.y * canvas.height);
    ctx.rotate((s.rotation * Math.PI) / 180);
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  // 2. Gambar Coretan Doodle / TTD
  if (doodleCanvas) {
    ctx.drawImage(doodleCanvas, 0, 0, canvas.width, canvas.height);
  }

  // 3. Stempel Watermark Acara (jika Mode Event / Wedding aktif)
  if (watermarkText && watermarkText.trim()) {
    ctx.save();
    const barHeight = Math.max(36, Math.round(canvas.height * 0.038));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);

    ctx.font = `600 ${Math.round(barHeight * 0.44)}px Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(watermarkText.trim(), canvas.width / 2, canvas.height - barHeight / 2);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

const PV_FLOATERS = [
  { icon: Camera, x: '5%', y: '16%', size: 44, anim: 'pv-float', dur: 7 },
  { icon: Aperture, x: '90%', y: '14%', size: 52, anim: 'pv-spin', dur: 18 },
  { icon: Focus, x: '4%', y: '50%', size: 40, anim: 'pv-pulse', dur: 3 },
  { icon: Zap, x: '93%', y: '48%', size: 36, anim: 'pv-flash', dur: 2.6 },
  { icon: Aperture, x: '6%', y: '78%', size: 56, anim: 'pv-spin', dur: 24 },
  { icon: Camera, x: '91%', y: '76%', size: 42, anim: 'pv-float', dur: 8 },
  { icon: Focus, x: '28%', y: '92%', size: 30, anim: 'pv-pulse', dur: 3.6 },
  { icon: Zap, x: '72%', y: '93%', size: 32, anim: 'pv-flash', dur: 3.2 },
];

const PV_CSS = `
@keyframes pv-float { 0%,100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-14px) rotate(4deg); } }
@keyframes pv-spin { to { transform: rotate(360deg); } }
@keyframes pv-pulse { 0%,100% { transform: scale(1); opacity: .25; } 50% { transform: scale(1.25); opacity: .6; } }
@keyframes pv-flash { 0%,60%,100% { opacity: .15; } 70%,80% { opacity: .75; } }
@keyframes pv-rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: translateY(0); } }
@keyframes pv-ring { 0% { box-shadow: 0 5px 0 rgba(0,20,60,.35), 0 0 0 0 rgba(255,255,255,.7); } 70% { box-shadow: 0 5px 0 rgba(0,20,60,.35), 0 0 0 16px rgba(255,255,255,0); } 100% { box-shadow: 0 5px 0 rgba(0,20,60,.35), 0 0 0 0 rgba(255,255,255,0); } }
@keyframes pb-shine { to { left: 130%; } }
@keyframes pb-wiggle { 0%,100% { transform: rotate(0); } 25% { transform: rotate(-14deg) scale(1.15); } 75% { transform: rotate(14deg) scale(1.15); } }
.pb-btn { position: relative; overflow: hidden; transition: transform .2s ease, background-color .2s ease; }
.pb-btn:hover:not(:disabled) { transform: translateY(-3px) scale(1.02); }
.pb-btn:active:not(:disabled) { transform: translateY(3px) scale(.97); }
.pb-btn::after { content: ''; position: absolute; top: 0; left: -75%; width: 50%; height: 100%; background: linear-gradient(120deg, transparent, rgba(255,255,255,.55), transparent); transform: skewX(-20deg); pointer-events: none; }
.pb-btn:hover:not(:disabled)::after { animation: pb-shine .7s ease; }
.pb-btn:hover:not(:disabled) svg { animation: pb-wiggle .5s ease; }
`;

interface Props {
  template: Template;
  photos: string[];
  bursts?: string[][];
  watermarkText?: string;
  onRetakeAll: () => void;
  onRetakeSlot: (slotIndex: number) => void;
  onChangeTemplate: (id: string) => void;
  onRestart: () => void;
}

export function FinalPreview({
  template,
  photos,
  bursts = [],
  watermarkText,
  onRetakeAll,
  onRetakeSlot,
  onChangeTemplate,
  onRestart,
}: Props) {
  const [viewMode, setViewMode] = useState<'photo' | 'boomerang'>('photo');
  const [result, setResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const [templateList, setTemplateList] = useState<Template[]>(allTemplates);
const [drive, setDrive] = useState<{ url: string; forResult: string; forStickers: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [stickerCatalog, setStickerCatalog] = useState<StickerItem[]>([]);
  const [placed, setPlaced] = useState<PlacedSticker[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [creativeTab, setCreativeTab] = useState<'stickers' | 'doodle'>('stickers');
  const [doodleTool, setDoodleTool] = useState<ToolType>('neon');
  const [doodleColor, setDoodleColor] = useState<string>('#ffffff');
  const [doodleSize, setDoodleSize] = useState<number>(6);
  const [imgDims, setImgDims] = useState<{ width: number; height: number }>({ width: 600, height: 900 });
  const doodleRef = useRef<DoodleCanvasHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchTemplates()
      .then((data) => {
        if (data && data.length > 0) setTemplateList(data);
      })
      .catch((err) => console.error(err));
  }, []);

  useEffect(() => {
  fetch(`${API_INDEX}/Stickers/all`)
    .then((r) => r.json())
    .then((d) => { if (Array.isArray(d)) setStickerCatalog(d); })
    .catch((e) => console.error(e));
}, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setResult(null);
    void (async () => {
      try {
        const url = await renderTemplate(template, photos, 2);
        if (!cancelled) {
          setResult(url);
          setLoading(false);
        }
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [template, photos]);


  const addSticker = async (st: StickerItem) => {
  sound.click();
  const im = await loadImg(st.url);
  const uid = `${st.id}-${Date.now()}`;
setPlaced((p) => [...p, { uid, src: st.url, x: 0.5, y: 0.5, w: 0.3, ratio: im.naturalHeight / im.naturalWidth, rotation: 0 }]);
  setSelected(uid);
};

const scaleSticker = (uid: string, factor: number) => {
  setPlaced((list) =>
    list.map((s) => (s.uid === uid ? { ...s, w: Math.min(1, Math.max(0.06, s.w * factor)) } : s)),
  );
};

const removeSticker = (uid: string) => {
  setPlaced((p) => p.filter((s) => s.uid !== uid));
  setSelected(null);
};

const startDrag = (e: ReactPointerEvent, uid: string, mode: 'move' | 'resize' | 'rotate') => {
  e.stopPropagation();
  e.preventDefault();
  setSelected(uid);
  const box = boxRef.current;
  if (!box) return;
  const rect = box.getBoundingClientRect();

    const move = (ev: PointerEvent) => {
    const px = (ev.clientX - rect.left) / rect.width;
    const py = (ev.clientY - rect.top) / rect.height;
    setPlaced((list) =>
      list.map((s) => {
        if (s.uid !== uid) return s;
        if (mode === 'move') {
          return { ...s, x: Math.min(1, Math.max(0, px)), y: Math.min(1, Math.max(0, py)) };
        }
        const cx = rect.left + s.x * rect.width;
        const cy = rect.top + s.y * rect.height;
        const dx = ev.clientX - cx;
        const dy = ev.clientY - cy;
        if (mode === 'rotate') {
          let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90; // 0° = handle tepat di atas
          if (ev.shiftKey) deg = Math.round(deg / 15) * 15;    // tahan Shift = snap tiap 15°
          return { ...s, rotation: deg };
        }
        // resize: putar balik pointer ke sumbu stiker supaya tetap benar saat sudah miring
        const r = (-s.rotation * Math.PI) / 180;
        const localX = dx * Math.cos(r) - dy * Math.sin(r);
        return { ...s, w: Math.min(1, Math.max(0.06, (Math.abs(localX) * 2) / rect.width)) };
      }),
    );
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
};

  const uploadToDrive = async (composedImg: string, currentPlaced: PlacedSticker[]) => {
    if (!composedImg || uploading) return;
    const stickerSig = JSON.stringify(currentPlaced);

    let customerName = '';
    try { customerName = sessionStorage.getItem('pb_customer_name') || ''; } catch {}

    setUploading(true);
    setDriveError(null);
    try {
      let boomerangGifB64: string | null = null;
      let boomerangVideoB64: string | null = null;

      if ((bursts && bursts.length > 0 && bursts.some((b) => b && b.length > 0)) || (photos && photos.length > 0)) {
        try {
          const bFrames = await generateStripBoomerangFrames(template, bursts, photos);
          if (bFrames && bFrames.length > 0) {
            // Encode HD GIF (720px short-side + Sierra-Lite dithering)
            const gifBlob = await encodeGifFromFrames(bFrames, 720, 80);
            boomerangGifB64 = await blobToBase64(gifBlob);

            // Encode HD Video MP4 (1080px short-side, 12 Mbps)
            try {
              const { blob: vidBlob } = await encodeVideoFromFrames(bFrames, 1080, 14, 2);
              boomerangVideoB64 = await blobToBase64(vidBlob);
            } catch (vErr) {
              console.warn('Gagal generate boomerang video saat save:', vErr);
            }
          }
        } catch (bErr) {
          console.warn('Gagal generate boomerang gif saat save:', bErr);
        }
      }

      const res = await fetch(`${API_INDEX}/Photos/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: composedImg,
          customer_name: customerName,
          template_slug: template.id,
          raw_photos: photos,
          boomerang_gif: boomerangGifB64,
          boomerang_video: boomerangVideoB64,
          boomerang_bursts: bursts && bursts.length > 0 ? bursts : null,
        }),
      });
      const text = await res.text();
      console.log('save response:', text);

      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        setDriveError('Respons server bukan JSON: ' + text.slice(0, 300));
        return;
      }

      if (data.drive_url) {
        setDrive({ url: data.folder_url || data.drive_url, forResult: result || composedImg, forStickers: stickerSig });
      } else {
        setDriveError('drive_url kosong. ' + JSON.stringify(data.drive_debug ?? data));
      }
    } catch (err) {
      setDriveError('Gagal menghubungi server: ' + String(err));
    } finally {
      setUploading(false);
    }
  };

  // Otomatis sinkronisasi ke Google Drive agar barcode langsung siap saat preview terbuka
  useEffect(() => {
    if (!result || loading) return;
    const timer = setTimeout(() => {
      if (!drive) {
        void uploadToDrive(result, placed);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [result, loading]);

  const handleDownload = async () => {
    if (!result || uploading) return;
    sound.click();
    setSelected(null);
    let finalImg = result;
    try {
      const dCanvas = doodleRef.current?.getCanvas();
      finalImg = await composeWithStickers(result, placed, dCanvas, watermarkText);
    } catch (err) {
      setDriveError('Stiker / coretan gagal digabung: ' + String(err));
      return;
    }

    const a = document.createElement('a');
    a.href = finalImg;
    a.download = `photobooth-${template.id}-${Date.now()}.png`;
    a.click();
    photos.forEach((p, i) => {
      setTimeout(() => {
        const link = document.createElement('a');
        link.href = p;
        link.download = `photobooth-${template.id}-mentah-${i + 1}.jpg`;
        link.click();
      }, 400 * (i + 1));            // diberi jeda supaya browser tidak memblokir
    });

    await uploadToDrive(finalImg, placed);
  };

  const handlePrint = async () => {
    if (!result) return;
    sound.click();
    setSelected(null);
    const dCanvas = doodleRef.current?.getCanvas();
    const finalImg = await composeWithStickers(result, placed, dCanvas, watermarkText);
    printSheet(await buildPrintSheet(finalImg));
  };

  // QR hanya tampil selama gambar di layar sama dengan gambar yang diunggah
const driveUrl = drive && drive.forResult === result && drive.forStickers === JSON.stringify(placed) ? drive.url : null;


  return (
    <div className="relative z-10 min-h-screen overflow-hidden bg-gradient-to-br from-[#082f6b] via-[#0b4a9e] to-[#1a73d9]">
      <style>{PV_CSS}</style>

      {/* Latar: ikon kamera digital yang bergerak pelan */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -right-24 bottom-1/4 h-80 w-80 rounded-full bg-sky-300/20 blur-3xl" />
        {PV_FLOATERS.map((f, i) => {
          const Icon = f.icon;
          return (
            <span
              key={i}
              className="absolute text-white/30"
              style={{ left: f.x, top: f.y, animation: `${f.anim} ${f.dur}s ease-in-out infinite`, animationDelay: `${i * 0.4}s` }}
            >
              <Icon size={f.size} strokeWidth={1.5} />
            </span>
          );
        })}
      </div>

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="text-center" style={{ animation: 'pv-rise .6s ease-out backwards' }}>
          <div className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 shadow-[0_4px_0_rgba(0,20,60,0.35)]">
            <Check size={14} className="text-sky-500" strokeWidth={3} />
            <span className="text-xs font-semibold text-[#0b4a9e]">Photos captured</span>
          </div>
          <h2
            className="mt-4 text-2xl font-extrabold uppercase text-white drop-shadow sm:text-3xl"
            style={{ letterSpacing: '0.2em' }}
          >
            Your Photo is Ready
          </h2>
        </div>

        {/* Tab Switcher: Foto Cetak vs Boomerang GIF */}
        <div className="mt-6 flex justify-center" style={{ animation: 'pv-rise .6s .1s ease-out backwards' }}>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-black/40 p-1.5 ring-1 ring-white/20 shadow-xl backdrop-blur">
            <button
              onClick={() => {
                sound.click();
                setViewMode('photo');
              }}
              className={`flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'photo'
                  ? 'bg-white text-[#0b4a9e] shadow-[0_3px_0_rgba(0,20,60,0.3)]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Images size={16} /> Foto Cetak &amp; Stiker
            </button>
            <button
              onClick={() => {
                sound.click();
                setViewMode('boomerang');
              }}
              className={`flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'boomerang'
                  ? 'bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white shadow-[0_3px_0_rgba(150,20,60,0.4)] scale-105'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Sparkles size={16} className="text-yellow-300 animate-spin" style={{ animationDuration: '3s' }} />
              <span>Boomerang / GIF ✨</span>
            </button>
          </div>
        </div>

        {viewMode === 'boomerang' ? (
          <div className="mt-8 flex justify-center w-full" style={{ animation: 'pv-rise .5s ease-out backwards' }}>
            <BoomerangPlayer template={template} photos={photos} bursts={bursts} />
          </div>
        ) : (
          <div className="mt-10 flex flex-col items-center gap-8 lg:flex-row lg:items-start lg:justify-center">

        {/* Panel Kreatif (Stiker & Coretan/Tanda Tangan) */}
        <div
          className="order-2 w-full max-w-md rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/25 backdrop-blur lg:order-1 lg:w-72"
          style={{ animation: 'pv-rise .5s .15s ease-out backwards' }}
        >
          {/* Tab Switcher: Stiker vs Doodle */}
          <div className="mb-3 flex rounded-xl bg-black/35 p-1 ring-1 ring-white/15">
            <button
              onClick={() => {
                sound.click();
                setCreativeTab('stickers');
                setSelected(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
                creativeTab === 'stickers'
                  ? 'bg-white text-[#0b4a9e] shadow-[0_2px_4px_rgba(0,0,0,0.25)]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Sparkles size={13} />
              <span>Stiker Lucu</span>
            </button>
            <button
              onClick={() => {
                sound.click();
                setCreativeTab('doodle');
                setSelected(null);
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
                creativeTab === 'doodle'
                  ? 'bg-gradient-to-r from-sky-400 to-blue-500 text-white shadow-[0_2px_4px_rgba(0,0,0,0.25)]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Edit3 size={13} />
              <span>Coret &amp; TTD</span>
            </button>
          </div>

          {creativeTab === 'stickers' ? (
            <>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/90">Pilih Stiker Booth</p>
              {stickerCatalog.length === 0 ? (
                <p className="text-xs text-white/70">Belum ada stiker.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {stickerCatalog.map((st) => (
                    <button key={st.id} onClick={() => addSticker(st)} title={st.name} className="pb-btn rounded-lg bg-white p-1.5 shadow">
                      <img src={st.url} crossOrigin="anonymous" alt={st.name} draggable={false} className="h-16 w-full object-contain" />
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-2.5 text-[10px] leading-snug text-white/70">
                Tap stiker untuk menempel. Seret untuk memindah, tarik handle biru/hijau untuk memperbesar atau memutar.
              </p>
              {placed.length > 0 && (
                <button
                  onClick={() => { setPlaced([]); setSelected(null); }}
                  className="mt-2 text-[11px] font-semibold text-rose-300 hover:text-white underline cursor-pointer"
                >
                  Hapus semua stiker
                </button>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Tool Selector */}
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/90">Jenis Goresan</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setDoodleTool('neon'); sound.click(); }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      doodleTool === 'neon' ? 'bg-sky-500 text-white shadow' : 'bg-black/30 text-white/80 hover:bg-black/50'
                    }`}
                  >
                    <Sparkles size={14} className="text-amber-300" />
                    <span>Neon Glow</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => { setDoodleTool('pen'); sound.click(); }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      doodleTool === 'pen' ? 'bg-sky-500 text-white shadow' : 'bg-black/30 text-white/80 hover:bg-black/50'
                    }`}
                  >
                    <PenTool size={14} />
                    <span>Spidol</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => { setDoodleTool('highlighter'); sound.click(); }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      doodleTool === 'highlighter' ? 'bg-sky-500 text-white shadow' : 'bg-black/30 text-white/80 hover:bg-black/50'
                    }`}
                  >
                    <Highlighter size={14} />
                    <span>Stabilo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => { setDoodleTool('eraser'); sound.click(); }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      doodleTool === 'eraser' ? 'bg-rose-500 text-white shadow' : 'bg-black/30 text-white/80 hover:bg-black/50'
                    }`}
                  >
                    <Eraser size={14} />
                    <span>Penghapus</span>
                  </button>
                </div>
              </div>

              {/* Color Swatches */}
              {doodleTool !== 'eraser' && (
                <div>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/90">Pilihan Warna</p>
                  <div className="flex items-center gap-2 flex-wrap">
                    {DOODLE_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => { setDoodleColor(c.hex); sound.click(); }}
                        style={{ backgroundColor: c.hex }}
                        className={`w-6 h-6 rounded-full transition-transform border-2 cursor-pointer ${
                          doodleColor === c.hex ? 'scale-125 border-white ring-2 ring-sky-300' : 'border-black/30 hover:scale-110'
                        }`}
                        title={c.name}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Brush Thickness */}
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/90">Ukuran Kuas</p>
                <div className="flex items-center gap-1.5 bg-black/30 p-1 rounded-xl">
                  {DOODLE_SIZES.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      onClick={() => { setDoodleSize(s.value); sound.click(); }}
                      className={`flex-1 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        doodleSize === s.value ? 'bg-white text-[#0b4a9e] shadow' : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actions: Undo, Redo, Clear */}
              <div className="flex items-center gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => doodleRef.current?.undo()}
                  className="flex-1 flex items-center justify-center gap-1 bg-white/10 hover:bg-white/20 text-white py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  title="Undo (Kembalikan)"
                >
                  <RotateCcw size={13} />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={() => doodleRef.current?.redo()}
                  className="flex-1 flex items-center justify-center gap-1 bg-white/10 hover:bg-white/20 text-white py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  title="Redo"
                >
                  <RotateCw size={13} />
                  <span>Redo</span>
                </button>
                <button
                  type="button"
                  onClick={() => doodleRef.current?.clear()}
                  className="flex items-center justify-center p-1.5 bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 rounded-lg cursor-pointer"
                  title="Hapus Semua Coretan"
                >
                  <Trash2 size={15} />
                </button>
              </div>

              <p className="text-[10px] leading-snug text-white/70">
                ✍️ Sentuh &amp; goreskan jari / stylus langsung di atas layar foto untuk tanda tangan atau gambar!
              </p>
            </div>
          )}
        </div>

        {/* Result */}
        <div className="order-1 flex flex-col items-center gap-4 lg:order-2" style={{ animation: 'pv-rise .7s .1s ease-out backwards' }}>

        <div className="relative rounded-3xl border-[6px] border-white bg-white/95 p-4 shadow-[0_10px_0_rgba(0,20,60,0.35),0_20px_50px_rgba(0,20,60,0.45)]">
          {['left-2 top-2 border-l-4 border-t-4 rounded-tl-lg', 'right-2 top-2 border-r-4 border-t-4 rounded-tr-lg', 'bottom-2 left-2 border-b-4 border-l-4 rounded-bl-lg', 'bottom-2 right-2 border-b-4 border-r-4 rounded-br-lg'].map((c) => (
            <span key={c} className={`pointer-events-none absolute h-6 w-6 border-[#0b4a9e]/60 ${c}`} />
          ))}
          {loading ? (
            <div className="flex items-center justify-center" style={{ width: 300, height: 400 }}>
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-sky-200 border-t-[#0b4a9e]" />
            </div>
          ) : result ? (
            <div ref={boxRef} className="relative inline-block select-none" onPointerDown={() => setSelected(null)}>
              <img
                src={result}
                alt="Final photobooth result"
                draggable={false}
                onLoad={(e) => {
                  setImgDims({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
                }}
                className="block rounded-lg object-contain shadow-lg"
                style={{ maxHeight: 'min(78vh, 780px)' }}
              />

              {/* Doodle / Signature Canvas Overlay */}
              <DoodleCanvas
                ref={doodleRef}
                width={imgDims.width}
                height={imgDims.height}
                isActive={creativeTab === 'doodle'}
                tool={doodleTool}
                color={doodleColor}
                size={doodleSize}
              />

              {/* Event Watermark Live Preview Overlay */}
              {watermarkText && (
                <div className="pointer-events-none absolute bottom-0 inset-x-0 bg-slate-900/80 py-1.5 text-center text-[11px] font-semibold text-white tracking-wide rounded-b-lg backdrop-blur-sm z-20">
                  {watermarkText}
                </div>
              )}
      {placed.map((s) => (
        <div
          key={s.uid}
          onPointerDown={(e) => startDrag(e, s.uid, 'move')}
          className="absolute cursor-move touch-none"
          style={{
            left: `${s.x * 100}%`,
            top: `${s.y * 100}%`,
            width: `${s.w * 100}%`,
              transform: `translate(-50%, -50%) rotate(${s.rotation}deg)`,
            outline: selected === s.uid ? '2px dashed #38bdf8' : 'none',
          }}
        >
          <img src={s.src} crossOrigin="anonymous" alt="" draggable={false} className="pointer-events-none block w-full select-none" />
         {selected === s.uid && (
          <>
            {/* Hapus */}
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => removeSticker(s.uid)}
              className="absolute -right-3 -top-3 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white shadow"
              aria-label="Hapus stiker"
            >
              ✕
            </button>

            {/* Putar (hijau) */}
            <span
              onPointerDown={(e) => startDrag(e, s.uid, 'rotate')}
              className="absolute -top-8 left-1/2 h-6 w-6 -translate-x-1/2 cursor-grab touch-none rounded-full border-2 border-white bg-emerald-500 shadow"
              title="Putar"
            />

            {/* Perbesar/perkecil dengan drag (biru) */}
            <span
              onPointerDown={(e) => startDrag(e, s.uid, 'resize')}
              className="absolute -bottom-3 -right-3 h-6 w-6 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-sky-500 shadow"
              title="Perbesar / perkecil"
            />

            {/* Tombol − dan + */}
            <div
              className="absolute -bottom-10 left-1/2 flex -translate-x-1/2 gap-2"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => scaleSticker(s.uid, 0.9)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-base font-bold text-[#0b4a9e] shadow"
                aria-label="Perkecil"
              >
                −
              </button>
              <button
                onClick={() => scaleSticker(s.uid, 1.1)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-base font-bold text-[#0b4a9e] shadow"
                aria-label="Perbesar"
              >
                +
              </button>
            </div>
          </>
        )}
        </div>
      ))}
    </div>
  ) : (
    <p className="text-sm text-neutral-500">Failed to render.</p>
  )}
</div>

  {loading && (
    <p className="text-xs font-medium text-white/80">Rendering your photos...</p>
  )}
</div>


          {/* Sidebar Actions */}
          <div className="order-3 flex w-full max-w-md flex-col gap-3 lg:w-72">
            <button
              onClick={handleDownload}
              disabled={loading || !result || uploading}
              className="pb-btn pv-ring flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-[#0b4a9e] shadow-[0_5px_0_rgba(0,20,60,0.35)] disabled:opacity-40"
              style={{ animation: 'pv-rise .5s .2s ease-out backwards, pv-ring 2.2s 1s infinite' }}
            >
              <Download size={18} strokeWidth={2.5} /> Download PNG
            </button>

            <button
              onClick={() => {
                sound.click();
                setViewMode('boomerang');
              }}
              className="pb-btn flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 px-6 py-3.5 text-sm font-bold text-white shadow-[0_5px_0_rgba(150,20,60,0.4)] hover:brightness-110 active:translate-y-0.5"
              style={{ animation: 'pv-rise .5s .25s ease-out backwards' }}
            >
              <Sparkles size={18} /> Lihat &amp; Download Boomerang ✨
            </button>

            <button
              onClick={handlePrint}
              disabled={loading || !result}
              className="pb-btn flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-[#0b4a9e] shadow-[0_5px_0_rgba(0,20,60,0.35)] disabled:opacity-40"
              style={{ animation: 'pv-rise .5s .3s ease-out backwards' }}
            >
              <Printer size={18} strokeWidth={2.5} /> Print
            </button>

            {uploading && (
              <div className="flex items-center justify-center gap-2 rounded-xl bg-white/20 p-3 text-xs font-semibold text-white backdrop-blur shadow">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Menyiapkan barcode & upload Boomerang HD...</span>
              </div>
            )}
            {driveUrl && (
              <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-5 text-center shadow-lg" style={{ animation: 'pv-rise .5s ease-out backwards' }}>
                <p className="text-xs font-bold uppercase tracking-wider text-[#0b4a9e]">
                  📲 Ambil di HP (Termasuk Boomerang HD)
                </p>
                <QRCodeSVG value={driveUrl} size={176} level="M" fgColor="#0b4a9e" bgColor="#ffffff" />
                <p className="text-xs leading-snug text-neutral-600">
                  Scan QR ini untuk download <b>Foto Template</b>, <b>Boomerang HD (GIF &amp; MP4)</b>, dan <b>Foto Mentah</b> langsung di HP!
                </p>
              </div>
            )}
            {driveError && (
              <p className="break-all rounded-lg bg-white/90 p-2 text-xs text-red-600">{driveError}</p>
            )}

            <button
              onClick={() => {
                sound.click();
                setShowTemplates((v) => !v);
              }}
              className="pb-btn flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-6 py-3 text-sm font-semibold text-white shadow-[0_4px_0_rgba(0,20,60,0.3)] hover:bg-white/25"
              style={{ animation: 'pv-rise .5s .4s ease-out backwards' }}
            >
              <Images size={18} /> Ganti Template
            </button>

            <button
              onClick={() => {
                sound.click();
                onRetakeAll();
              }}
              className="pb-btn flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-6 py-3 text-sm font-semibold text-white shadow-[0_4px_0_rgba(0,20,60,0.3)] hover:bg-white/25"
              style={{ animation: 'pv-rise .5s .5s ease-out backwards' }}
            >
              <RotateCcw size={18} /> Ulangi Semua Foto (Retake All)
            </button>

            <button
              onClick={() => {
                sound.click();
                onRestart();
              }}
              className="cursor-pointer rounded-xl px-6 py-2.5 text-center text-sm font-medium text-white/80 transition-all hover:-translate-y-0.5 hover:text-white"
              style={{ animation: 'pv-rise .5s .6s ease-out backwards' }}
            >
              Mulai Sesi Baru
            </button>

            {/* Individual Photo Retake Box */}
            <div className="mt-2 rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/25 backdrop-blur" style={{ animation: 'pv-rise .5s .7s ease-out backwards' }}>
              <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-white/90">
                Ulangi Foto Tertentu (Retake)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(Array.isArray(photos) ? photos : []).map((p, idx) => (
                  p ? (
                  <div key={idx} className="flex flex-col items-center gap-1.5 rounded-lg bg-white p-1.5 shadow">
                    <img src={p} alt={`Foto ${idx + 1}`} className="h-16 w-full rounded object-cover" />
                    <button
                      onClick={() => {
                        sound.click();
                        onRetakeSlot(idx);
                      }}
                      className="pb-btn flex w-full cursor-pointer items-center justify-center gap-1 rounded bg-[#0b4a9e] py-1 text-[10px] font-semibold text-white hover:bg-[#1a73d9]"
                      title={`Ulangi Foto ${idx + 1}`}
                    >
                      <RotateCcw size={10} /> Retake #{idx + 1}
                    </button>
                  </div>
                  ) : null
                ))}
              </div>
            </div>

            {/* Template Switcher */}
            {showTemplates && (
              <div className="mt-2 rounded-2xl bg-[#082f6b]/95 p-3.5 shadow-2xl ring-1 ring-white/30" style={{ animation: 'pv-rise .35s ease-out backwards' }}>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-white/80">Pilih Template Lain</p>
                  <button onClick={() => setShowTemplates(false)} className="text-xs text-white/70 hover:text-white">✕</button>
                </div>
                <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto">
                  {templateList.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        sound.click();
                        onChangeTemplate(t.id);
                        setShowTemplates(false);
                      }}
                      className={`rounded-lg p-2 transition-all hover:-translate-y-0.5 ${
                        template.id === t.id ? 'bg-white/25 ring-2 ring-sky-300' : 'hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-center rounded bg-white/90 p-1.5" style={{ minHeight: 80 }}>
                        <TemplatePreview template={t} />
                      </div>
                      <p className="mt-1.5 truncate text-[10px] text-white/80">{t.name}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
