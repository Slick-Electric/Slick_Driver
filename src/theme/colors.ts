export interface ThemePalette {
  bg: string;
  card: string;
  cardElevated: string;
  mintCard: string;
  mintBorder: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  cyan: string;
  cyanSoft: string;
  cyanText: string;
  green: string;
  greenSoft: string;
  greenText: string;
  orange: string;
  orangeSoft: string;
  amber: string;
  amberSoft: string;
  amberText: string;
  red: string;
  redSoft: string;
  redText: string;
  purple: string;
  purpleSoft: string;
  onPrimary: string;
  codeBg: string;
  codeText: string;
}

export const DARK_COLORS: ThemePalette = {
  bg: '#000000',
  card: '#141517',
  cardElevated: '#0B0C0E',
  mintCard: '#122214',
  mintBorder: 'transparent',
  border: 'transparent',
  textPrimary: '#FFFFFF',
  textSecondary: '#9CA3AF',
  textMuted: '#6B7280',
  cyan: '#C8F23A',
  cyanSoft: 'rgba(200, 242, 58, 0.14)',
  cyanText: '#C8F23A',
  green: '#22C55E',
  greenSoft: 'rgba(34, 197, 94, 0.16)',
  greenText: '#4ADE80',
  orange: '#C8F23A',
  orangeSoft: 'rgba(200, 242, 58, 0.16)',
  amber: '#84CC16',
  amberSoft: 'rgba(132, 204, 22, 0.16)',
  amberText: '#BEF264',
  red: '#EF4444',
  redSoft: '#2E1113',
  redText: '#FCA5A5',
  purple: '#84CC16',
  purpleSoft: 'rgba(132, 204, 22, 0.14)',
  onPrimary: '#111827',
  codeBg: '#0B0C0E',
  codeText: '#C8F23A',
};

export const LIGHT_COLORS: ThemePalette = {
  bg: '#FFFFFF',
  card: '#F1F5F9',
  cardElevated: '#FFFFFF',
  mintCard: '#ECFCCB',
  mintBorder: 'transparent',
  border: 'transparent',
  textPrimary: '#111827',
  textSecondary: '#4B5563',
  textMuted: '#6B7280',
  cyan: '#65A30D',
  cyanSoft: '#ECFCCB',
  cyanText: '#4D7C0F',
  green: '#16A34A',
  greenSoft: '#DCFCE7',
  greenText: '#15803D',
  orange: '#C8F23A',
  orangeSoft: '#ECFCCB',
  amber: '#65A30D',
  amberSoft: '#ECFCCB',
  amberText: '#3F6212',
  red: '#DC2626',
  redSoft: '#FEE2E2',
  redText: '#B91C1C',
  purple: '#4D7C0F',
  purpleSoft: '#ECFCCB',
  onPrimary: '#111827',
  codeBg: '#F8FAFC',
  codeText: '#15803D',
};

// Default export used by static stylesheets; dynamic components read theme from useBms().
export const COLORS = DARK_COLORS;
