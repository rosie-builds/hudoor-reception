import type { ApptStatus, PreRegStatus, ShiftKind } from './types';

export const AR_WEEKDAYS = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const pad = (n: number) => String(n).padStart(2, '0');

export function dateKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseLocal(iso: string): Date {
  // stored as local wall clock "YYYY-MM-DDTHH:mm:ss"
  const [d, t] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm, ss] = (t || '00:00:00').split(':').map(Number);
  return new Date(y, m - 1, day, hh || 0, mm || 0, ss || 0);
}

export function longDate(iso: string): string {
  const d = parseLocal(iso.length > 10 ? iso : `${iso}T00:00:00`);
  return `${AR_WEEKDAYS[d.getDay()]} ${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function shortDate(iso: string): string {
  const d = parseLocal(iso.length > 10 ? iso : `${iso}T00:00:00`);
  return `${d.getDate()} ${AR_MONTHS[d.getMonth()]}`;
}

export function weekdayOf(day: string): string {
  return AR_WEEKDAYS[parseLocal(`${day}T00:00:00`).getDay()];
}

export function addDaysKey(day: string, delta: number): string {
  const d = parseLocal(`${day}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return dateKey(d);
}

/** "اليوم" / "بكرة" / "أمس" or the weekday name. */
export function relativeDay(day: string, today = dateKey()): string {
  if (day === today) return 'اليوم';
  if (day === addDaysKey(today, 1)) return 'بكرة';
  if (day === addDaysKey(today, -1)) return 'أمس';
  return weekdayOf(day);
}

/** 24h clock for stamps: "14:10". */
export function timeOf(iso: string): string {
  return iso.slice(11, 16);
}

export function clockTime(iso: string): string {
  const d = parseLocal(iso);
  const h = d.getHours();
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(d.getMinutes())} ${suffix}`;
}

export function minutesSince(iso: string, now = new Date()): number {
  return Math.max(0, Math.round((now.getTime() - parseLocal(iso).getTime()) / 60000));
}

export function humanDuration(mins: number): string {
  if (mins < 1) return 'أقل من دقيقة';
  if (mins < 60) return `${mins} دقيقة`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!m) return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
  return `${h} ساعة و${m} دقيقة`;
}

export function clockNow(d = new Date()): string {
  const h = d.getHours();
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad(h12)}:${pad(d.getMinutes())} ${suffix}`;
}

/** minutes from midnight → "HH:MM" */
export function hhmm(mins: number): string {
  const m = Math.max(0, Math.min(24 * 60, Math.round(mins)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** minutes from midnight for a stamp or "HH:MM" */
export function minutesOfDay(iso: string): number {
  const t = iso.length > 5 ? iso.slice(11, 16) : iso;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function isPast(iso: string): boolean {
  return parseLocal(iso).getTime() < Date.now();
}

export const SHIFT_LABEL: Record<ShiftKind, string> = {
  morning: 'صباحي',
  evening: 'مسائي',
  night: 'ليلي',
  off: 'راحة',
};

export const SHIFT_HOURS: Record<ShiftKind, string> = {
  morning: '8ص — 4م',
  evening: '4م — 12ص',
  night: '12ص — 8م',
  off: '—',
};

export const APPT_STATUS_LABEL: Record<ApptStatus, string> = {
  pending: 'منتظر',
  arrived: 'حاضر',
  done: 'تم',
  canceled: 'ملغي',
  no_show: 'لم يحضر',
};

export const APPT_STATUS_TONE: Record<ApptStatus, string> = {
  pending: 'amber',
  arrived: 'sage',
  done: 'ink',
  canceled: 'muted',
  no_show: 'rose',
};

export const PREREG_STATUS_LABEL: Record<PreRegStatus, string> = {
  pending: 'متوقع',
  used: 'سجّل وصول',
  canceled: 'ملغي',
  expired: 'انتهى',
};

export const PREREG_STATUS_TONE: Record<PreRegStatus, string> = {
  pending: 'sky',
  used: 'sage',
  canceled: 'muted',
  expired: 'muted',
};

export const PURPOSES = ['زيارة', 'اجتماع عمل', 'مقابلة عمل', 'تسليم مستندات', 'صيانة', 'استفسار', 'توصيل'];
