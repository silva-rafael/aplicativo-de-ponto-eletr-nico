import type { GeoPosition, GeofenceEvaluation, Workplace } from '../types';

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function calculateBearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dLambda = toRadians(lon2 - lon1);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return ((theta * 180) / Math.PI + 360) % 360;
}

export function evaluateGeofence(
  position: GeoPosition | null,
  workplaces: Workplace[],
  preferredWorkplaceId?: string
): GeofenceEvaluation {
  const activeWorkplaces = workplaces.filter((w) => w.active);

  if (activeWorkplaces.length === 0) {
    return {
      nearestWorkplace: null,
      matchedWorkplace: null,
      distanceMeters: null,
      isWithinFence: false,
      canRegister: false,
      statusMessage: 'Nenhum local autorizado cadastrado.',
    };
  }

  if (!position) {
    const fallback =
      activeWorkplaces.find((w) => w.id === preferredWorkplaceId) ?? activeWorkplaces[0];
    return {
      nearestWorkplace: fallback,
      matchedWorkplace: null,
      distanceMeters: null,
      isWithinFence: false,
      canRegister: false,
      statusMessage: 'Aguardando sinal de GPS para autenticar sua localização.',
    };
  }

  const ranked = activeWorkplaces
    .map((workplace) => ({
      workplace,
      distance: calculateDistanceMeters(
        position.latitude,
        position.longitude,
        workplace.latitude,
        workplace.longitude
      ),
    }))
    .sort((a, b) => a.distance - b.distance);

  const preferred = preferredWorkplaceId
    ? ranked.find((item) => item.workplace.id === preferredWorkplaceId)
    : undefined;

  const insideAny = ranked.find((item) => item.distance <= item.workplace.radiusMeters);
  const target =
    preferred && preferred.distance <= preferred.workplace.radiusMeters
      ? preferred
      : insideAny ?? preferred ?? ranked[0];

  const isWithinFence = target.distance <= target.workplace.radiusMeters;
  const canRegister = isWithinFence || target.workplace.allowRemoteException;

  let statusMessage = '';
  if (isWithinFence) {
    statusMessage = `Localização autenticada a ${formatDistance(target.distance)} de ${target.workplace.name}.`;
  } else if (target.workplace.allowRemoteException) {
    statusMessage = `Fora do raio (${formatDistance(target.distance)} de ${target.workplace.name}). Exceção remota permitida.`;
  } else {
    const excess = target.distance - target.workplace.radiusMeters;
    statusMessage = `Fora da área autorizada (${formatDistance(excess)} além do limite de ${target.workplace.radiusMeters} m).`;
  }

  return {
    nearestWorkplace: target.workplace,
    matchedWorkplace: isWithinFence ? target.workplace : null,
    distanceMeters: target.distance,
    isWithinFence,
    canRegister,
    statusMessage,
  };
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
}

export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}
