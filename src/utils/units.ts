import type { UnitSystem } from '../types/bim';

export const METRIC_UNITS: UnitSystem[] = ['m', 'cm', 'mm'];
export const IMPERIAL_UNITS: UnitSystem[] = ['ft', 'in'];
export const isImperial = (u: UnitSystem) => u === 'ft' || u === 'in';

/**
 * `size` is the length the value belongs to (the whole measurement for its ΔX, the longest side of an element): when that is
 * under 1 cm, metric values are written in hundredths of a millimetre, or they would all read 0.000 m.
 */
export function formatDistance(meters: number, unit: UnitSystem, size = Infinity): string {
  if (Math.abs(size) < 0.01 && !isImperial(unit)) return `${(meters * 1000).toFixed(2)} mm`;
  if (unit === 'mm') return `${Math.round(meters * 1000)} mm`;
  if (unit === 'cm') return `${(meters * 100).toFixed(1)} cm`;
  if (unit === 'in') return `${(meters / 0.0254).toFixed(2)} in`;
  if (unit === 'ft') {
    // feet and inches, inches to 1/16 in
    const total16 = Math.round((Math.abs(meters) / 0.0254) * 16);
    // a length that rounds to nothing is 0", not -0"
    const sign = meters < 0 && total16 > 0 ? '-' : '';
    const feet = Math.floor(total16 / (16 * 12));
    const inches16 = total16 - feet * 16 * 12;
    const whole = Math.floor(inches16 / 16);
    let frac = inches16 % 16;
    let den = 16;
    while (frac > 0 && frac % 2 === 0) {
      frac /= 2;
      den /= 2;
    }
    const inchText = frac > 0 ? `${whole ? `${whole} ` : ''}${frac}/${den}` : `${whole}`;
    return feet > 0 ? `${sign}${feet}' ${inchText}"` : `${sign}${inchText}"`;
  }
  return `${meters.toFixed(3)} m`;
}

/** Unit system stored per browser; falls back to metres. */
export const UNIT_STORAGE_KEY = 'kubiro_unit_system';
export function readUnitSystem(): UnitSystem {
  try {
    const v = localStorage.getItem(UNIT_STORAGE_KEY);
    return v === 'm' || v === 'cm' || v === 'mm' || v === 'ft' || v === 'in' ? v : 'm';
  } catch {
    return 'm';
  }
}
export function writeUnitSystem(u: UnitSystem): void {
  try {
    localStorage.setItem(UNIT_STORAGE_KEY, u);
  } catch {
    // not remembered
  }
}
