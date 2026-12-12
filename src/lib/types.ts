export type ShiftKind = 'morning' | 'evening' | 'night' | 'off';
export type ApptStatus = 'pending' | 'arrived' | 'done' | 'canceled' | 'no_show';
export type RoomStatus = 'available' | 'busy' | 'maintenance';

export interface Settings {
  orgName: string;
  deskLabel: string;
  workStart: string;
  workEnd: string;
  badgePrefix: string;
}

export interface Staff {
  id: number;
  name: string;
  role: string;
  department: string | null;
  phone: string | null;
  active: number;
  today_shift?: ShiftKind | null;
  on_shift_now?: boolean;
}

export interface Booking {
  id: number;
  room_id: number;
  title: string;
  starts_at: string;
  ends_at: string;
  status: 'booked' | 'canceled';
  note: string | null;
  host_staff_id: number | null;
  host_name: string | null;
  room_name: string | null;
}

export interface Room {
  id: number;
  name: string;
  floor: string | null;
  capacity: number;
  status: RoomStatus;
  note: string | null;
  bookings?: Booking[];
  current_booking?: Booking | null;
  bookings_today?: number;
}

export interface Visitor {
  id: number;
  name: string;
  phone: string | null;
  company: string | null;
  purpose: string;
  badge_no: number;
  check_in: string;
  check_out: string | null;
  note: string | null;
  appointment_id: number | null;
  host_staff_id: number | null;
  room_id: number | null;
  host_name: string | null;
  room_name: string | null;
}

export interface Appointment {
  id: number;
  title: string;
  visitor_name: string;
  phone: string | null;
  company: string | null;
  starts_at: string;
  ends_at: string;
  status: ApptStatus;
  note: string | null;
  host_staff_id: number | null;
  room_id: number | null;
  host_name: string | null;
  room_name: string | null;
  visitor_id: number | null;
}

export interface Shift {
  id: number;
  staff_id: number;
  day: string;
  kind: ShiftKind;
}

export interface DashboardSummary {
  date: string;
  now: string;
  kpi: {
    visitorsToday: number;
    insideNow: number;
    apptsTotal: number;
    apptsPending: number;
    apptsArrived: number;
    apptsDone: number;
    roomsTotal: number;
    roomsBusy: number;
    staffOnShift: number;
    shiftKind: ShiftKind;
  };
  activeVisitors: Visitor[];
  nextAppointments: Appointment[];
  rooms: Room[];
  hourly: { hour: number; count: number }[];
  alerts: { kind: string; text: string; ids: number[] }[];
}

export interface DailyReport {
  date: string;
  visitorsTotal: number;
  insideNow: number;
  closed: number;
  avgMinutes: number;
  appointments: Record<ApptStatus, number>;
  utilization: { id: number; name: string; floor: string | null; minutes: number; pct: number; status: RoomStatus }[];
  hourly: { hour: number; count: number }[];
  hosts: { name: string; c: number }[];
  purposes: { name: string; c: number }[];
  shiftCounts: Record<ShiftKind, number>;
  settings: Settings;
}

export interface AppInfo {
  name: string;
  subtitle: string;
  version: string;
  settings: Settings;
  sqlite: string;
  counts: { staff: number; rooms: number; visitors: number; appointments: number; bookings: number };
}

export interface ShiftWeek {
  startDate: string;
  days: string[];
  staff: Staff[];
  shifts: Shift[];
}
