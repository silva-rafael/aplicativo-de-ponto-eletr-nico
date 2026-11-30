import { AlertTriangle, Building2, Compass, MapPinOff, Navigation, ShieldCheck } from 'lucide-react';
import type { GeoPosition, GeofenceEvaluation } from '../types';
import { calculateBearingDegrees, formatCoordinates, formatDistance } from '../utils/geo';

interface GeofenceRadarProps {
  position: GeoPosition | null;
  evaluation: GeofenceEvaluation;
  geoError: string | null;
  isLocating: boolean;
  onRefreshGps: () => void;
}

export function GeofenceRadar({
  position,
  evaluation,
  geoError,
  isLocating,
  onRefreshGps,
}: GeofenceRadarProps) {
  const workplace = evaluation.nearestWorkplace;

  // Compute user marker coordinates inside a 220x220 SVG viewport
  // Center is (110, 110); geofence perimeter circle radius = 68px
  const cx = 110;
  const cy = 110;
  const fenceRadiusPx = 68;

  let userX = cx;
  let userY = cy;
  let isClamped = false;

  if (position && workplace && evaluation.distanceMeters !== null) {
    const bearing = calculateBearingDegrees(
      workplace.latitude,
      workplace.longitude,
      position.latitude,
      position.longitude
    );
    const ratio = evaluation.distanceMeters / Math.max(workplace.radiusMeters, 1);
    const visualDist = Math.min(ratio, 1.32) * fenceRadiusPx;
    isClamped = ratio > 1.32;
    const rad = ((bearing - 90) * Math.PI) / 180;
    userX = cx + visualDist * Math.cos(rad);
    userY = cy + visualDist * Math.sin(rad);
  }

  const accuracyRadiusPx =
    position && workplace
      ? Math.min(
          28,
          Math.max(8, (position.accuracyMeters / Math.max(workplace.radiusMeters, 1)) * fenceRadiusPx)
        )
      : 10;

  const fenceStroke = !workplace
    ? '#cbd5e1'
    : evaluation.isWithinFence
      ? '#15803d'
      : workplace.allowRemoteException
        ? '#b45309'
        : '#b91c1c';

  const fenceFill = !workplace
    ? 'rgba(241, 245, 249, 0.5)'
    : evaluation.isWithinFence
      ? 'rgba(21, 128, 61, 0.06)'
      : workplace.allowRemoteException
        ? 'rgba(180, 83, 9, 0.06)'
        : 'rgba(185, 28, 28, 0.05)';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Autenticação por Geolocalização
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {workplace
              ? `${workplace.name} · Raio permitido de ${workplace.radiusMeters} m`
              : 'Nenhum local autorizado configurado'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshGps}
          disabled={isLocating}
          className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Navigation className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} />
          {isLocating ? 'Localizando' : 'Atualizar GPS'}
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5 pt-1">
        <div className="shrink-0 relative">
          <svg
            viewBox="0 0 220 220"
            className="w-44 h-44 select-none"
            role="img"
            aria-label="Mapa de cerca geográfica do ponto eletrônico"
          >
            {/* Outer reference ring */}
            <circle
              cx={cx}
              cy={cy}
              r={96}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {/* Crosshair axes */}
            <line x1={cx} y1={10} x2={cx} y2={210} stroke="#f1f5f9" strokeWidth="1" />
            <line x1={10} y1={cy} x2={210} y2={cy} stroke="#f1f5f9" strokeWidth="1" />

            {/* Cardinal labels */}
            <text x={cx} y={10} textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
              N
            </text>
            <text x={212} y={cy + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
              L
            </text>
            <text x={cx} y={216} textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
              S
            </text>
            <text x={8} y={cy + 3} textAnchor="start" className="fill-slate-400 text-[9px] font-mono">
              O
            </text>

            {/* Inner 50% ring */}
            <circle
              cx={cx}
              cy={cy}
              r={fenceRadiusPx * 0.5}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1"
            />

            {/* Geofence boundary */}
            <circle
              cx={cx}
              cy={cy}
              r={fenceRadiusPx}
              fill={fenceFill}
              stroke={fenceStroke}
              strokeWidth="1.75"
              strokeDasharray={evaluation.isWithinFence ? undefined : '5 4'}
            />

            {/* Authorized workplace center marker */}
            <circle cx={cx} cy={cy} r={5} fill="#0f172a" />
            <circle cx={cx} cy={cy} r={2} fill="#ffffff" />

            {/* User live GPS position */}
            {position && workplace && (
              <g>
                <circle
                  cx={userX}
                  cy={userY}
                  r={accuracyRadiusPx}
                  fill={evaluation.isWithinFence ? 'rgba(29, 78, 216, 0.14)' : 'rgba(185, 28, 28, 0.14)'}
                />
                <circle
                  cx={userX}
                  cy={userY}
                  r={6}
                  fill={evaluation.isWithinFence ? '#1d4ed8' : '#b91c1c'}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                {isClamped && (
                  <text
                    x={userX}
                    y={userY - 10}
                    textAnchor="middle"
                    className="fill-red-700 text-[9px] font-mono font-semibold"
                  >
                    +dist
                  </text>
                )}
              </g>
            )}
          </svg>
        </div>

        <div className="flex-1 w-full space-y-3">
          {/* Explicit Status Banner (Icon + Text, never color alone) */}
          <div className="pt-1">
            {geoError ? (
              <div className="flex items-start gap-2.5 text-red-700">
                <MapPinOff className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">Sinal GPS indisponível</p>
                  <p className="text-slate-600 mt-0.5">{geoError}</p>
                </div>
              </div>
            ) : !workplace ? (
              <div className="flex items-start gap-2.5 text-amber-700">
                <Building2 className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">Sem cerca geográfica ativa</p>
                  <p className="text-slate-600 mt-0.5">
                    É necessário ao menos um local autorizado para validar registros.
                  </p>
                </div>
              </div>
            ) : evaluation.isWithinFence ? (
              <div className="flex items-start gap-2.5 text-emerald-700">
                <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">Localização autenticada</p>
                  <p className="text-slate-600 mt-0.5">{evaluation.statusMessage}</p>
                </div>
              </div>
            ) : workplace.allowRemoteException ? (
              <div className="flex items-start gap-2.5 text-amber-700">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">Registro externo autorizado</p>
                  <p className="text-slate-600 mt-0.5">{evaluation.statusMessage}</p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 text-red-700">
                <MapPinOff className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold">Fora da cerca geográfica</p>
                  <p className="text-slate-600 mt-0.5">{evaluation.statusMessage}</p>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3 grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-slate-500 block">Distância do local</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 block">
                {evaluation.distanceMeters !== null
                  ? formatDistance(evaluation.distanceMeters)
                  : '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Precisão do GPS</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 block">
                {position ? `±${Math.round(position.accuracyMeters)} m` : '—'}
              </span>
            </div>
            <div className="col-span-2">
              <span className="text-slate-500 flex items-center gap-1">
                <Compass className="w-3 h-3" />
                Coordenadas capturadas
              </span>
              <span className="font-mono tabular-nums text-slate-700 mt-0.5 block truncate">
                {position ? formatCoordinates(position.latitude, position.longitude) : 'Aguardando captura...'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
