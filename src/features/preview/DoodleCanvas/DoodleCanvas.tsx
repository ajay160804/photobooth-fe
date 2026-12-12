import { useRef, useEffect, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import { sound } from '@/features/common/sound';

export interface DoodleCanvasHandle {
  getCanvas: () => HTMLCanvasElement | null;
  clear: () => void;
  undo: () => void;
  redo: () => void;
  isEmpty: () => boolean;
}

interface Props {
  width: number;
  height: number;
  isActive: boolean;
  tool?: ToolType;
  color?: string;
  size?: number;
}

export type ToolType = 'pen' | 'neon' | 'highlighter' | 'eraser';

interface Stroke {
  tool: ToolType;
  color: string;
  size: number;
  points: { x: number; y: number }[];
}

export const DOODLE_COLORS = [
  { name: 'Putih', hex: '#ffffff' },
  { name: 'Emas', hex: '#fcd34d' },
  { name: 'Pink Neon', hex: '#f43f5e' },
  { name: 'Biru Cyan', hex: '#38bdf8' },
  { name: 'Hijau Neon', hex: '#4ade80' },
  { name: 'Ungu Pastel', hex: '#c084fc' },
  { name: 'Hitam', hex: '#0f172a' },
];

export const DOODLE_SIZES = [
  { label: 'Tipis', value: 3 },
  { label: 'Sedang', value: 6 },
  { label: 'Tebal', value: 12 },
];

export const DoodleCanvas = forwardRef<DoodleCanvasHandle, Props>(function DoodleCanvas(
  { width, height, isActive, tool: controlledTool, color: controlledColor, size: controlledSize },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [internalTool] = useState<ToolType>('neon');
  const [internalColor] = useState<string>('#ffffff');
  const [internalSize] = useState<number>(6);

  const activeTool = controlledTool ?? internalTool;
  const activeColor = controlledColor ?? internalColor;
  const activeSize = controlledSize ?? internalSize;

  const strokesRef = useRef<Stroke[]>([]);
  const undoneStrokesRef = useRef<Stroke[]>([]);
  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  // Redraw all strokes on canvas
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokesRef.current) {
      if (stroke.points.length < 2) continue;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);

      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height);
      }

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = stroke.size * 2;
        ctx.stroke();
      } else if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size * 2.2;
        ctx.stroke();
      } else if (stroke.tool === 'neon') {
        ctx.globalCompositeOperation = 'source-over';
        // Outer glow
        ctx.shadowColor = stroke.color;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
        ctx.stroke();

        // Bright white center line
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, stroke.size * 0.45);
        ctx.stroke();
      } else {
        // Normal Pen
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size;
        ctx.stroke();
      }

      ctx.restore();
    }
  }, []);

  // Update canvas resolution when dimensions change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      redraw();
    }
  }, [width, height, redraw]);

  const handleUndo = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    sound.click();
    const popped = strokesRef.current.pop();
    if (popped) undoneStrokesRef.current.push(popped);
    redraw();
  }, [redraw]);

  const handleRedo = useCallback(() => {
    if (undoneStrokesRef.current.length === 0) return;
    sound.click();
    const restored = undoneStrokesRef.current.pop();
    if (restored) strokesRef.current.push(restored);
    redraw();
  }, [redraw]);

  const handleClear = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    sound.click();
    strokesRef.current = [];
    undoneStrokesRef.current = [];
    redraw();
  }, [redraw]);

  // Expose imperative handle to parent
  useImperativeHandle(
    ref,
    () => ({
      getCanvas: () => canvasRef.current,
      clear: handleClear,
      undo: handleUndo,
      redo: handleRedo,
      isEmpty: () => strokesRef.current.length === 0,
    }),
    [handleClear, handleUndo, handleRedo]
  );

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    isDrawingRef.current = true;
    currentStrokeRef.current = {
      tool: activeTool,
      color: activeColor,
      size: activeSize,
      points: [{ x, y }],
    };

    strokesRef.current.push(currentStrokeRef.current);
    undoneStrokesRef.current = [];
    redraw();
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current || !isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    currentStrokeRef.current.points.push({ x, y });
    redraw();
  };

  const stopDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    currentStrokeRef.current = null;
    try {
      if (canvasRef.current && canvasRef.current.hasPointerCapture(e.pointerId)) {
        canvasRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={startDrawing}
      onPointerMove={draw}
      onPointerUp={stopDrawing}
      onPointerCancel={stopDrawing}
      className={`absolute inset-0 z-30 touch-none ${
        isActive ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      }`}
    />
  );
});
