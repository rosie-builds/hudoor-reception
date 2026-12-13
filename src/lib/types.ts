export type ShiftKind = 'morning' | 'evening' | 'night' | 'off';
export type ApptStatus = 'pending' | 'arrived' | 'done' | 'canceled' | 'no_show';
export type RoomStatus = 'available' | 'busy' | 'maintenance';
export type PreRegStatus = 'pending' | 'used' | 'canceled' | 'expired';

export interface Settings {
  orgName: string;
  deskLabel: string;
  workStart: string;
  workEnd: string;
  badgePrefix: string;
  badgeNote: string;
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
  kind?: ShiftKind;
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
  occupancy?: number;
  free_seats?: number;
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
  pre_reg_id: number | null;
  badge_printed_at: string | null;
  notified_at: string | null;
  host_staff_id: number | null;
  room_id: number | null;
  host_name: string | null;
  room_name: string | null;
  room_floor: string | null;
  notification?: { id: number; host_name: string; title: string; body: string } | null;
  pre_reg_code?: string | null;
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
  booking_id: number | null;
  host_name: string | null;
  room_name: string | null;
  room_floor: string | null;
  visitor_id: number | null;
  source?: 'appointment' | 'booking';
}

export interface PreReg {
  id: number;
  code: string;
  visitor_name: string;
  phone: string | null;
  company: string | null;
  purpose: string;
  host_staff_id: number | null;
  room_id: number | null;
  expected_at: string;
  status: PreRegStatus;
  note: string | null;
  visitor_id: number | null;
  created_at: string;
  host_name: string | null;
  room_name: string | null;
  room_floor: string | null;
}

export interface Parcel {
  id: number;
  ref: string;
  courier: string | null;
  company: string | null;
  recipient_name: string;
  recipient_staff_id: number | null;
  description: string | null;
  received_at: string;
  received_by_staff_id: number | null;
  collected_at: string | null;
  collected_by: string | null;
  collected_phone: string | null;
  note: string | null;
  recipient_staff_name: string | null;
  received_by_name: string | null;
}

export interface Notification {
  id: number;
  kind: string;
  staff_id: number | null;
  visitor_id: number | null;
  parcel_id: number | null;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  staff_name: string | null;
}

export interface Handover {
  id: number;
  day: string;
  shift_kind: 'morning' | 'evening' | 'night';
  from_staff_id: number | null;
  to_staff_id: number | null;
  body: string;
  created_at: string;
  ack_at: string | null;
  ack_staff_id: number | null;
  from_name: string | null;
  to_name: string | null;
  ack_name: string | null;
}

export interface ShiftLogEntry {
  at: string;
  kind: string;
  icon: string;
  text: string;
  who?: string | null;
  acked?: boolean;
}

export interface Shift {
  id: number;
  staff_id: number;
  day: string;
  kind: ShiftKind;
}

export interface CalendarItem {
  id: number;
  title: string;
  visitor_name: string;
  starts_at: string;
  ends_at: string;
  status: ApptStatus;
  host_staff_id: number | null;
  room_id: number | null;
  booking_id: number | null;
  host_name: string | null;
  room_name: string | null;
  source: 'appointment' | 'booking';
  resource_id: number | null;
}

export interface CalendarData {
  startDate: string;
  days: string[];
  by: 'host' | 'room';
  resources: { id: number; name: string; sub: string; capacity?: number; status?: RoomStatus }[];
  items: CalendarItem[];
  workStart: string;
  workEnd: string;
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
    apptsNoShow: number;
    roomsTotal: number;
    roomsBusy: number;
    staffOnShift: number;
    shiftKind: ShiftKind;
    parcelsWaiting: number;
    expectedToday: number;
    lateArrivals: number;
    unreadNotifications: number;
    capacity: number;
  };
  activeVisitors: Visitor[];
  nextAppointments: Appointment[];
  lateAppointments: Appointment[];
  rooms: Room[];
  hourly: { hour: number; count: number }[];
  alerts: { kind: string; text: string; ids: number[] }[];
  parcels: Parcel[];
  preRegs: PreReg[];
  onDuty: Staff[];
  settings: Settings;
}

export interface BoardData {
  now: string;
  inside: Visitor[];
  rooms: (Room & { occupancy: number; guests: string[] })[];
  settings: Settings;
  totals: { inside: number; capacity: number; roomsBusy: number; visitorsToday: number; expectedToday: number };
}

export interface ReportDay {
  day: string;
  visitors: number;
  closed: number;
  inside: number;
  avgMinutes: number;
  appts: number;
  arrived: number;
  done: number;
  canceled: number;
  noShow: number;
  noShowRate: number;
  parcelsIn: number;
  parcelsOut: number;
  hours: { hour: number; count: number }[];
}

export interface ReportRange {
  from: string;
  to: string;
  days: ReportDay[];
  hours: number[];
  hourly: { hour: number; count: number }[];
  utilization: { id: number; name: string; floor: string | null; capacity: number; minutes: number; pct: number }[];
  hosts: { name: string; c: number }[];
  purposes: { name: string; c: number }[];
  shiftCounts: Record<ShiftKind, number>;
  settings: Settings;
  totals: {
    visitors: number;
    closed: number;
    avgMinutes: number;
    appts: number;
    arrived: number;
    done: number;
    canceled: number;
    noShow: number;
    noShowRate: number;
    parcelsIn: number;
    parcelsOut: number;
    inside: number;
  };
}

export interface AppInfo {
  name: string;
  subtitle: string;
  version: string;
  settings: Settings;
  sqlite: string;
  now: string;
  counts: {
    staff: number;
    rooms: number;
    visitors: number;
    appointments: number;
    bookings: number;
    parcels: number;
    prereg: number;
    notifications: number;
  };
}

export interface ShiftWeek {
  startDate: string;
  days: string[];
  staff: Staff[];
  shifts: Shift[];
}
