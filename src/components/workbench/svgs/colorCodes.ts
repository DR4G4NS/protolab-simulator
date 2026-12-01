import { LedColor } from '../../../types/circuit';

// ============================================================================
// EIA 4-Band Resistor Color Code Calculator
// ============================================================================

const DIGIT_COLORS: Record<number, string> = {
  0: '#1A1C20', // Black
  1: '#7C3F1D', // Brown
  2: '#DC2626', // Red
  3: '#EA580C', // Orange
  4: '#EAB308', // Yellow
  5: '#16A34A', // Green
  6: '#2563EB', // Blue
  7: '#7E22CE', // Violet
  8: '#6B7280', // Gray
  9: '#F8FAFC', // White
};

const MULTIPLIER_COLORS: Record<number, string> = {
  [-2]: '#CBD5E1', // Silver (0.01)
  [-1]: '#D4AF37', // Gold (0.1)
  0: '#1A1C20',
  1: '#7C3F1D',
  2: '#DC2626',
  3: '#EA580C',
  4: '#EAB308',
  5: '#16A34A',
  6: '#2563EB',
  7: '#7E22CE',
};

export interface ResistorBands {
  band1: string;
  band2: string;
  multiplier: string;
  tolerance: string;
}

export function getResistorColorBands(ohms: number): ResistorBands {
  const safeOhms = Number.isFinite(ohms) && ohms > 0 ? ohms : 220;
  let scaled = safeOhms;
  let exp = 0;

  while (scaled >= 100) {
    scaled /= 10;
    exp += 1;
  }
  while (scaled < 10 && exp > -2) {
    scaled *= 10;
    exp -= 1;
  }

  const rounded = Math.round(scaled);
  let d1 = Math.floor(rounded / 10);
  let d2 = rounded % 10;
  if (d1 >= 10) {
    d1 = 1;
    d2 = 0;
    exp += 1;
  }

  const clampedExp = Math.max(-2, Math.min(7, exp));
  return {
    band1: DIGIT_COLORS[Math.max(0, Math.min(9, d1))] ?? '#7C3F1D',
    band2: DIGIT_COLORS[Math.max(0, Math.min(9, d2))] ?? '#1A1C20',
    multiplier: MULTIPLIER_COLORS[clampedExp] ?? '#7C3F1D',
    tolerance: '#D4AF37', // 5% Gold
  };
}

// ============================================================================
// Ceramic Capacitor 3-Digit EIA Code (e.g. 100nF -> "104")
// ============================================================================

export function getCeramicCapCode(farads: number): string {
  const safe = Number.isFinite(farads) && farads > 0 ? farads : 100e-9;
  const pf = safe * 1e12;
  if (pf < 100) {
    return String(Math.max(1, Math.round(pf)));
  }
  let val = pf;
  let zeros = 0;
  while (val >= 100) {
    val /= 10;
    zeros += 1;
  }
  const sig = Math.round(val);
  if (sig >= 100) {
    return `10${zeros + 1}`;
  }
  return `${sig}${zeros}`;
}

// ============================================================================
// Optical LED Palettes
// ============================================================================

export interface LedVisualPalette {
  bodyOff: string;
  bodyTint: string;
  coreLit: string;
  glow: string;
  ring: string;
}

export const LED_PALETTES: Record<LedColor, LedVisualPalette> = {
  red: {
    bodyOff: '#7F1D1D',
    bodyTint: '#DC2626',
    coreLit: '#FF8A80',
    glow: '#FF2A2A',
    ring: '#EF4444',
  },
  amber: {
    bodyOff: '#78350F',
    bodyTint: '#D97706',
    coreLit: '#FDE68A',
    glow: '#F59E0B',
    ring: '#FBBF24',
  },
  yellow: {
    bodyOff: '#713F12',
    bodyTint: '#CA8A04',
    coreLit: '#FEF9C3',
    glow: '#FACC15',
    ring: '#FDE047',
  },
  green: {
    bodyOff: '#14532D',
    bodyTint: '#16A34A',
    coreLit: '#A7F3D0',
    glow: '#22C55E',
    ring: '#34D399',
  },
  blue: {
    bodyOff: '#1E3A8A',
    bodyTint: '#2563EB',
    coreLit: '#BFDBFE',
    glow: '#3B82F6',
    ring: '#60A5FA',
  },
  white: {
    bodyOff: '#475569',
    bodyTint: '#CBD5E1',
    coreLit: '#FFFFFF',
    glow: '#E0F2FE',
    ring: '#F8FAFC',
  },
};

// ============================================================================
// Voltage Map Color Scale (for Live Voltage-Map Overlay on Breadboard Holes)
// ============================================================================

export function voltageToHeatColor(voltage: number | undefined): string {
  if (voltage === undefined || !Number.isFinite(voltage)) {
    return 'transparent';
  }
  if (Math.abs(voltage) < 0.08) {
    return '#3B82F6'; // Crisp blue for ~0V / GND
  }
  if (voltage < 0) {
    return '#8B5CF6'; // Violet for negative rails
  }
  if (voltage < 1.8) {
    return '#06B6D4'; // Cyan for low positive
  }
  if (voltage < 3.6) {
    return '#10B981'; // Emerald for ~3.3V logic
  }
  if (voltage < 6.5) {
    return '#F59E0B'; // Amber for ~5V logic
  }
  return '#EF4444'; // Coral-Red for high voltage (>= 6.5V)
}

// ============================================================================
// FLIR Ironbow Thermal Camera Palette (25°C Ambient -> 220°C+ Incandescent)
// ============================================================================

export function temperatureToIronbow(tempC: number): string {
  const t = Math.max(0, Math.min(1, (tempC - 25) / 185));
  if (t < 0.18) {
    // Deep thermal indigo -> purple
    const f = t / 0.18;
    return `rgb(${Math.round(45 + f * 75)}, ${Math.round(25 + f * 15)}, ${Math.round(135 + f * 55)})`;
  }
  if (t < 0.42) {
    // Purple -> thermal magenta/crimson
    const f = (t - 0.18) / 0.24;
    return `rgb(${Math.round(120 + f * 115)}, ${Math.round(40 - f * 10)}, ${Math.round(190 - f * 120)})`;
  }
  if (t < 0.68) {
    // Crimson -> Signal Orange
    const f = (t - 0.42) / 0.26;
    return `rgb(${Math.round(235 + f * 20)}, ${Math.round(30 + f * 115)}, ${Math.round(70 - f * 55)})`;
  }
  if (t < 0.88) {
    // Signal Orange -> Bright Amber-Yellow
    const f = (t - 0.68) / 0.2;
    return `rgb(255, ${Math.round(145 + f * 95)}, ${Math.round(15 + f * 75)})`;
  }
  // Incandescent white-hot
  const f = (t - 0.88) / 0.12;
  return `rgb(255, ${Math.round(240 + f * 15)}, ${Math.round(90 + f * 165)})`;
}
