import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { AppInfo, Booking, Room, RoomStatus, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { clockTime, dateKey, longDate } from '../lib/format';

const STATUS_LABEL: Record<RoomStatus, string> = { available: 'متاحة', busy: 'مشغولة', maintenance: 'صيانة' };

function pct(iso: string, dayStart: number, span: number): number {
  const t = new Date(iso).getTime() - dayStart;
  return Math.max(0, Math.min(100, (t / span) * 100));
}

export default function Rooms({ onChanged }: { onChanged: () => void }) {
  const [day, setDay] = useState(dateKey());
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [settings, setSettings] = useState<AppInfo['settings'] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    roomId: '', title: '', date: dateKey(), startTime: '10:00', endTime: '11:00', hostStaffId: '', note: '',
  });

  const load = useCallback(async () => {
    setRooms(await call<Room[]>('rooms.list', { date: day }));
  }, [day]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
    void call<AppInfo>('app.info').then((i) => setSettings(i.settings));
  }, []);

  const setStatus = async (room: Room, status: RoomStatus) => {
    try {
      await call('rooms.setStatus', { id: room.id, status });
      push(`«${room.name}» — ${STATUS_LABEL[status]}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const cancel = async (b: Booking) => {
    try {
      await call('bookings.cancel', { id: b.id });
      push('تم إلغاء الحجز');
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await call('bookings.create', { ...form, hostStaffId: form.hostStaffId || null });
      push('تم حجز القاعة');
      setOpen(false);
      setForm({ ...form, title: '', note: '' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const workStart = settings?.workStart ?? '08:00';
  const workEnd = settings?.workEnd ?? '20:00';
  const dayStart = new Date(`${day}T${workStart}:00`).getTime();
  const dayEnd = new Date(`${day}T${workEnd}:00`).getTime();
  const span = Math.max(1, dayEnd - dayStart);

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 16.5 }}>القاعات والغرف</h2>
            <div className="card-sub num">{longDate(day)} · {workStart} — {workEnd}</div>
          </div>
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <input className="input num" type="date" value={day} onChange={(e) => setDay(e.target.value || dateKey())} style={{ width: 165 }} />
            <button
              className="btn btn-primary"
              onClick={() => {
                setError('');
                setForm({ ...form, date: day, roomId: rooms?.[0] ? String(rooms[0].id) : '' });
                setOpen(true);
              }}
              data-testid="room-book"
            >
              <Icon name="plus" size={17} />
              حجز قاعة
            </button>
          </div>
        </div>
      </Card>

      {!rooms ? (
        <Loading />
      ) : rooms.length === 0 ? (
        <Card>
          <Empty icon="rooms" title="مفيش قاعات مسجلة" />
        </Card>
      ) : (
        <div className="rooms-grid">
          {rooms.map((r) => {
            const busy = !!r.current_booking || (r.occupancy ?? 0) > 0;
            const cls = r.status === 'maintenance' ? 'maint' : busy ? 'busy' : '';
            const occ = r.occupancy ?? 0;
            const fill = Math.min(100, Math.round((occ / Math.max(1, r.capacity)) * 100));
            return (
              <div className={`room-card ${cls}`} key={r.id} data-testid={`room-card-${r.id}`}>
                <div className="room-card-head">
                  <div className="avatar copper">
                    <Icon name="door" size={16} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3>{r.name}</h3>
                    <div className="room-meta num">
                      {r.floor || '—'} · سعة {r.capacity} فرد · {(r.bookings || []).filter((b) => b.status === 'booked').length} حجز النهاردة
                    </div>
                  </div>
                  <select
                    className="select"
                    style={{ width: 108, padding: '5px 8px', fontSize: 12 }}
                    value={r.status}
                    onChange={(e) => void setStatus(r, e.target.value as RoomStatus)}
                    aria-label="حالة القاعة"
                  >
                    <option value="available">متاحة</option>
                    <option value="busy">مشغولة</option>
                    <option value="maintenance">صيانة</option>
                  </select>
                </div>

                <div className="occupancy">
                  <div className="occ-head">
                    <span>
                      <Icon name="users" size={14} /> الإشغال دلوقتي
                    </span>
                    <strong className="num" data-testid={`room-occ-${r.id}`}><span dir="ltr">{occ}/{r.capacity}</span></strong>
                  </div>
                  <div className="occ-bar">
                    <i style={{ width: `${fill}%` }} className={fill > 80 ? 'hot' : ''} />
                  </div>
                </div>

                <div className="room-timeline">
                  {(r.bookings || []).map((b) => {
                    const start = pct(b.starts_at, dayStart, span);
                    const end = pct(b.ends_at, dayStart, span);
                    return (
                      <div
                        key={b.id}
                        className={`room-block ${b.status === 'canceled' ? 'canceled' : ''}`}
                        style={{ insetInlineStart: `${start}%`, width: `${Math.max(3, end - start)}%` }}
                        title={`${b.title} · ${clockTime(b.starts_at)} — ${clockTime(b.ends_at)}`}
                        onClick={() => b.status === 'booked' && void cancel(b)}
                      >
                        {b.title}
                      </div>
                    );
                  })}
                </div>
                <div className="room-hours num">
                  <span>{clockTime(`${day}T${workStart}:00`)}</span>
                  <span>{clockTime(`${day}T${workEnd}:00`)}</span>
                </div>

                <div className="room-now">
                  <Icon name="clock" size={14} />
                  {r.current_booking ? (
                    <span>
                      دلوقتي: <strong>{r.current_booking.title}</strong> · لـ {clockTime(r.current_booking.ends_at)}
                    </span>
                  ) : (
                    <span>مفيش حجز في الوقت الحالي</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {open && (
        <Modal
          title="حجز قاعة"
          sub="النظام بيرفض أي تعارض في نفس القاعة — على مستوى قاعدة البيانات"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="booking-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'تأكيد الحجز'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error" data-testid="booking-error">{error}</div>}
          <div className="form-grid">
            <Field label="القاعة">
              <select className="select" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })} data-testid="booking-room">
                {(rooms || []).map((r) => (
                  <option key={r.id} value={r.id}>{r.name} — {r.floor}</option>
                ))}
              </select>
            </Field>
            <Field label="عنوان الحجز">
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus data-testid="booking-title" />
            </Field>
            <Field label="التاريخ">
              <input className="input num" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="المسؤول">
              <select className="select" value={form.hostStaffId} onChange={(e) => setForm({ ...form, hostStaffId: e.target.value })}>
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="من">
              <input className="input num" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} data-testid="booking-from" />
            </Field>
            <Field label="إلى">
              <input className="input num" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} data-testid="booking-to" />
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
