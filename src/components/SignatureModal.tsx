import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, FileDown, ShieldCheck, X } from 'lucide-react';

interface SignatureModalProps {
  isOpen: boolean;
  employeeName: string;
  signerName: string;
  signerEmail: string;
  periodLabel: string;
  totalWorkedLabel: string;
  geoSummaryLabel: string;
  isGenerating: boolean;
  onClose: () => void;
  onConfirmGenerate: (signatureDataUrl: string | null) => Promise<void>;
}

export function SignatureModal({
  isOpen,
  employeeName,
  signerName,
  signerEmail,
  periodLabel,
  totalWorkedLabel,
  geoSummaryLabel,
  isGenerating,
  onClose,
  onConfirmGenerate,
}: SignatureModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(300, Math.round(rect.width * dpr));
    canvas.height = Math.max(140, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.2;
    }
    setHasStroke(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const getLocalPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getLocalPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getLocalPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!hasStroke) setHasStroke(true);
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleConfirm = async () => {
    const canvas = canvasRef.current;
    const dataUrl = hasStroke && canvas ? canvas.toDataURL('image/png') : null;
    await onConfirmGenerate(dataUrl);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signature-modal-title"
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 id="signature-modal-title" className="text-base font-semibold text-slate-900">
              Assinar e Gerar PDF do Espelho de Ponto
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {employeeName} · {periodLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de assinatura"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Audit Summary */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 grid grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-slate-500 block">Total Trabalhado</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 block">
              {totalWorkedLabel}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Marcações GPS</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 block">
              {geoSummaryLabel}
            </span>
          </div>
        </div>

        {/* Touch & Mouse Canvas Signature Pad */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700">
              Assinatura manuscrita digital (opcional)
            </label>
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasStroke}
              className="min-h-[36px] px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Eraser className="w-3.5 h-3.5" />
              Limpar
            </button>
          </div>

          <div className="relative border border-dashed border-slate-300 rounded-xl bg-white overflow-hidden">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: 'none' }}
              className="w-full h-36 sm:h-40 cursor-crosshair block"
            />
            {!hasStroke && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                Desenhe sua assinatura aqui com o dedo ou mouse
              </span>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            O PDF incluirá todas as marcações com latitude, longitude, precisão GPS, distância
            ao local autorizado e carimbo eletrônico SHA-256 em nome de{' '}
            <strong className="text-slate-900">{signerName}</strong> ({signerEmail}).
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="sm:flex-1 min-h-[48px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium rounded-xl transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isGenerating}
            className="sm:flex-[2] min-h-[48px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            {isGenerating
              ? 'Gerando PDF...'
              : hasStroke
                ? 'Assinar e Baixar PDF'
                : 'Baixar PDF Certificado'}
          </button>
        </div>
      </div>
    </div>
  );
}
