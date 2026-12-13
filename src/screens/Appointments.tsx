import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../lib/api';
import type { Appointment, ApptStatus, CalendarData, CalendarItem, Room, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, Segmented, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import {
  APPT_STATUS_LABEL, APPT_STATUS_TONE, addDaysKey, clockTime, dateKey, hhmm, longDate,
  minutesOfDay, parseLocal, relativeDay, timeOf,
} from '../lib/format';

type Filter = 'all' | ApptStatus;
type View = 'list' | 'day' | 'week';
type By = 'host' | 'room';

function saturdayOf(day: string): string {
  const d = parseLocal(`${day}T00:00:00`);
  const back = (d.getDay() + 1) % 7; // Egyptian week starts on Saturday
  d.setDate(d.getDate() - back);
  return dateKey(d);
}

const emptyForm = {
  title: '', visitorName: '', phone: '', company: '', date: dateKey(),
  startTime: '10:00', duration: '30', hostStaffId: '', roomId: '', note: '',
};

export default function Appointments({ onChanged }: { onChanged: () => void }) {
  const [view, setView] = useState<View>('day');
  const [by, setBy] = useState<By>('host');
  const [day, setDay] = useState(dateKey());
  const [filter, setFilter] = useState<Filter>('all');
  const [rows, setRows] = useState<Appointment[] | null>(null);
  const [cal, setCal] = useState<CalendarData | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState<CalendarItem | Appointment | null>(null);
  const [moveForm, setMoveForm] = useState({ date: dateKey(), startTime: '10:00' });
  const [drag, setDrag] = useState<CalendarItem | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState(emptyForm);

  const weekStart = useMemo(() => saturdayOf(day), [day]);

  const load = useCallback(async () => {
    if (view === 'list') {
      setRows(await call<Appointment[]>('appointments.list', { date: day, status: filter }));
      setCal(null);
    } else {
      const data = await call<CalendarData>('appointments.calendar', {
        startDate: view === 'week' ? weekStart : day,
        days: view === 'week' ? 7 : 1,
        by,
      });
      setCal(data);
      setRows(null);
    }
  }, [view, day, filter, by, weekStart]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
    void call<Room[]>('rooms.list', { date: day }).then(setRooms);
  }, [day]);

  const setStatus = async (a: { id: number; title: string }, status: ApptStatus) => {
    try {
      await call('appointments.setStatus', { id: a.id, status });
      push(`«${a.title}» — ${APPT_STATUS_LABEL[status]}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const checkIn = async (a: Appointment | CalendarItem) => {
    try {
      const res = await call<{ badge_no: number }>('visitors.checkIn', {
        name: a.visitor_name,
        phone: 'phone' in a ? a.phone : null,
        company: 'company' in a ? a.company : null,
        purpose: 'اجتماع عمل',
        hostStaffId: a.host_staff_id,
        roomId: a.room_id,
        appointmentId: a.id,
        note: a.title,
      });
      push(`تم تسجيل حضور ${a.visitor_name} — شارة ${res.badge_no}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const remove = async (a: { id: number }) => {
    try {
      await call('appointments.remove', { id: a.id });
      push('تم حذف الميعاد');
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
      await call('appointments.create', { ...form, hostStaffId: form.hostStaffId || null, roomId: form.roomId || null });
      push('تم إضافة الميعاد');
      setOpen(false);
      setForm({ ...form, title: '', visitorName: '', phone: '', company: '', note: '' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const openMove = (item: CalendarItem | Appointment) => {
    setError('');
    setMoveForm({ date: item.starts_at.slice(0, 10), startTime: item.starts_at.slice(11, 16) });
    setMoving(item);
  };

  const submitMove = async () => {
    if (!moving) return;
    setSaving(true);
    setError('');
    try {
      const res = await call<{ starts_at: string }>('appointments.reschedule', {
        id: moving.id, date: moveForm.date, startTime: moveForm.startTime,
      });
      push(`اتنقل «${moving.title}» لـ ${relativeDay(res.starts_at.slice(0, 10))} ${timeOf(res.starts_at)}`);
      setMoving(null);
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const dropOn = async (targetDay: string, startTime: string) => {
    setHover(null);
    if (!drag) return;
    if (drag.source !== 'appointment') {
      push('الحجز ده مش ميعاد — نقل المواعيد بس', 'error');
      setDrag(null);
      return;
    }
    const item = drag;
    setDrag(null);
    try {
      const res = await call<{ starts_at: string }>('appointments.reschedule', { id: item.id, date: targetDay, startTime });
      push(`اتنقل «${item.title}» لـ ${relativeDay(targetDay)} ${timeOf(res.starts_at)}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  /* geometry for the day grid */
  const dayStart = cal ? minutesOfDay(cal.workStart) : 8 * 60;
  const dayEnd = cal ? minutesOfDay(cal.workEnd) : 20 * 60;
  const span = Math.max(60, dayEnd - dayStart);
  const slots = useMemo(() => {
    const out: string[] = [];
    for (let m = dayStart; m < dayEnd; m += 30) out.push(hhmm(m));
    return out;
  }, [dayStart, dayEnd]);
  const hourLabels = useMemo(() => {
    const out: { label: string; pct: number }[] = [];
    for (let m = dayStart; m < dayEnd; m += 60) out.push({ label: hhmm(m).slice(0, 2), pct: ((m - dayStart) / span) * 100 });
    return out;
  }, [dayStart, dayEnd, span]);

  const itemsFor = (resourceId: number) => (cal ? cal.items.filter((i) => i.resource_id === resourceId) : []);
  const shift = (delta: number) => setDay((d) => addDaysKey(d, view === 'week' ? delta * 7 : delta));

  const counts = rows
    ? {
        all: rows.length,
        pending: rows.filter((r) => r.status === 'pending').length,
        arrived: rows.filter((r) => r.status === 'arrived').length,
        done: rows.filter((r) => r.status === 'done').length,
      }
    : { all: 0, pending: 0, arrived: 0, done: 0 };

  const renderBlock = (item: CalendarItem) => {
    const start = Math.max(0, Math.min(100, ((minutesOfDay(item.starts_at) - dayStart) / span) * 100));
    const width = Math.max(2, Math.min(100 - start, ((minutesOfDay(item.ends_at) - minutesOfDay(item.starts_at)) / span) * 100));
    return (
      <div
        key={`${item.source}-${item.id}`}
        className={`cal-block ${item.status} ${item.source === 'booking' ? 'is-booking' : ''}`}
        style={{ insetInlineStart: `${start}%`, width: `${width}%` }}
        draggable={item.source === 'appointment'}
        onDragStart={(e) => {
          setDrag(item);
          e.dataTransfer.setData('text/plain', String(item.id));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDrag(null)}
        onDoubleClick={() => item.source === 'appointment' && openMove(item)}
        title={`${item.title} · ${timeOf(item.starts_at)}–${timeOf(item.ends_at)} — اسحب لتغيير الوقت`}
        data-testid={`appt-block-${item.source === 'appointment' ? item.id : `b${item.id}`}`}
      >
        <span className="cb-time num">{timeOf(item.starts_at)}</span>
        <span className="cb-title">{item.title}</span>
      </div>
    );
  };

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12, flexWrap: 'wrap' }}>
          <Segmented<View>
            value={view}
            onChange={setView}
            options={[
              { value: 'day', label: 'يوم' },
              { value: 'week', label: 'أسبوع' },
              { value: 'list', label: 'قائمة' },
            ]}
          />
          {view !== 'list' && (
            <Segmented<By>
              value={by}
              onChange={setBy}
              options={[
                { value: 'host', label: 'حسب المضيف' },
                { value: 'room', label: 'حسب القاعة' },
              ]}
            />
          )}
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <button className="btn btn-sm" onClick={() => shift(-1)} aria-label="السابق">
              <Icon name="arrowRight" size={15} />
            </button>
            <button className="btn btn-sm" onClick={() => setDay(dateKey())}>اليوم</button>
            <button className="btn btn-sm" onClick={() => shift(1)} aria-label="التالي">
              <Icon name="arrowLeft" size={15} />
            </button>
            <input className="input num" type="date" value={day} onChange={(e) => setDay(e.target.value || dateKey())} style={{ width: 160 }} />
            <button
              className="btn btn-primary"
              onClick={() => { setError(''); setForm({ ...form, date: day }); setOpen(true); }}
              data-testid="appt-new"
            >
              <Icon name="plus" size={17} />
              ميعاد جديد
            </button>
          </div>
        </div>
        <div className="row" style={{ padding: '0 18px 14px', gap: 10, flexWrap: 'wrap' }}>
          <span className="pill ink num">
            {view === 'week' ? `${longDate(weekStart)} — ${longDate(addDaysKey(weekStart, 6))}` : longDate(day)}
          </span>
          <span className="pill sage"><span className="dot" /> حاضر</span>
          <span className="pill amber"><span className="dot" /> منتظر</span>
          <span className="pill rose"><span className="dot" /> لم يحضر</span>
          {view !== 'list' && (
            <span className="hint-line" style={{ margin: 0 }}>
              <Icon name="grip" size={14} />
              اسحب الميعاد على خانة تانية لنقله — التعارض بيترفض
            </span>
          )}
        </div>

        {view === 'list' && (
          <>
            <div className="row" style={{ padding: '0 18px 12px', gap: 12 }}>
              <Segmented<Filter>
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'الكل', count: counts.all },
                  { value: 'pending', label: 'منتظر', count: counts.pending },
                  { value: 'arrived', label: 'حاضر', count: counts.arrived },
                  { value: 'done', label: 'تم', count: counts.done },
                ]}
              />
            </div>
            {!rows ? (
              <Loading />
            ) : rows.length === 0 ? (
              <Empty icon="calendar" title="مفيش مواعيد في اليوم ده" hint="أضف ميعاد جديد وهيتسجل في القاعة المختارة" />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>الوقت</th>
                      <th>الميعاد</th>
                      <th>الزائر</th>
                      <th>المضيف</th>
                      <th>القاعة</th>
                      <th>الحالة</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr key={a.id}>
                        <td className="nowrap">
                          <div className="cell-strong num">{clockTime(a.starts_at)}</div>
                          <div className="cell-sub num">لـ {clockTime(a.ends_at)}</div>
                        </td>
                        <td>
                          <div className="cell-strong">{a.title}</div>
                          {a.note && <div className="cell-sub">{a.note}</div>}
                        </td>
                        <td>
                          <div>{a.visitor_name}</div>
                          <div className="cell-sub">{a.company || a.phone || '—'}</div>
                        </td>
                        <td className="cell-sub">{a.host_name || '—'}</td>
                        <td className="cell-sub">{a.room_name || '—'}</td>
                        <td>
                          <span className={`pill ${APPT_STATUS_TONE[a.status]}`}>{APPT_STATUS_LABEL[a.status]}</span>
                        </td>
                        <td>
                          <div className="cell-actions">
                            {a.status === 'pending' && (
                              <>
                                <button className="btn btn-sm" onClick={() => void checkIn(a)}>تسجيل حضور</button>
                                <button className="btn btn-quiet btn-sm" onClick={() => void setStatus(a, 'no_show')}>لم يحضر</button>
                              </>
                            )}
                            {a.status === 'arrived' && (
                              <button className="btn btn-sm" onClick={() => void setStatus(a, 'done')}>إنهاء</button>
                            )}
                            <button className="btn btn-quiet btn-sm" onClick={() => openMove(a)} title="نقل الميعاد">
                              <Icon name="handover" size={15} />
                            </button>
                            {(a.status === 'pending' || a.status === 'arrived') && (
                              <button className="btn btn-quiet btn-sm" onClick={() => void setStatus(a, 'canceled')}>إلغاء</button>
                            )}
                            <button className="btn btn-quiet btn-sm" onClick={() => void remove(a)} title="حذف">
                              <Icon name="trash" size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {view === 'day' && (
          !cal ? <Loading /> : (
            <div className="cal-day" data-testid="cal-day">
              <div className="cal-head">
                <div className="cal-res-col" />
                <div className="cal-hours">
                  {hourLabels.map((h) => (
                    <span key={h.label} className="cal-hour num" style={{ insetInlineStart: `${h.pct}%` }}>{h.label}</span>
                  ))}
                </div>
              </div>
              {cal.resources.map((r) => (
                <div className="cal-row" key={r.id}>
                  <div className="cal-res-col">
                    <strong>{r.name}</strong>
                    <span>{r.sub}</span>
                  </div>
                  <div className="cal-track">
                    <div className="cal-slots">
                      {slots.map((t) => (
                        <div
                          key={t}
                          className={`cal-slot ${hover === `${r.id}-${t}` ? 'hover' : ''}`}
                          data-time={t}
                          data-testid={`slot-${r.id}-${t}`}
                          onDragOver={(e) => { e.preventDefault(); setHover(`${r.id}-${t}`); }}
                          onDragLeave={() => setHover(null)}
                          onDrop={(e) => { e.preventDefault(); void dropOn(day, t); }}
                        />
                      ))}
                    </div>
                    {itemsFor(r.id).map(renderBlock)}
                  </div>
                </div>
              ))}
              {cal.items.length === 0 && (
                <div className="empty" style={{ padding: 26 }}>
                  <strong>مفيش مواعيد في اليوم ده</strong>
                  <span>أضف ميعاد جديد أو اسحب ميعاد من يوم تاني</span>
                </div>
              )}
            </div>
          )
        )}

        {view === 'week' && (
          !cal ? <Loading /> : (
            <div className="cal-week" data-testid="cal-week">
              <div className="cal-week-head">
                <div className="cal-res-col" />
                {cal.days.map((d) => (
                  <div key={d} className={`cal-week-day ${d === dateKey() ? 'today' : ''}`}>
                    <strong>{relativeDay(d)}</strong>
                    <span className="num">{d.slice(8)}/{d.slice(5, 7)}</span>
                  </div>
                ))}
              </div>
              {cal.resources.map((r) => (
                <div className="cal-week-row" key={r.id}>
                  <div className="cal-res-col">
                    <strong>{r.name}</strong>
                    <span>{r.sub}</span>
                  </div>
                  {cal.days.map((d) => (
                    <div
                      key={d}
                      className={`week-cell ${hover === `${r.id}-${d}` ? 'hover' : ''}`}
                      data-testid={`week-cell-${r.id}-${d}`}
                      onDragOver={(e) => { e.preventDefault(); setHover(`${r.id}-${d}`); }}
                      onDragLeave={() => setHover(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        const time = drag ? drag.starts_at.slice(11, 16) : '09:00';
                        void dropOn(d, time);
                      }}
                    >
                      {cal.items
                        .filter((i) => i.resource_id === r.id && i.starts_at.slice(0, 10) === d)
                        .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1))
                        .map((i) => (
                          <div
                            key={`${i.source}-${i.id}`}
                            className={`week-item ${i.status} ${i.source === 'booking' ? 'is-booking' : ''}`}
                            draggable={i.source === 'appointment'}
                            onDragStart={(e) => { setDrag(i); e.dataTransfer.setData('text/plain', String(i.id)); }}
                            onDragEnd={() => setDrag(null)}
                            onDoubleClick={() => i.source === 'appointment' && openMove(i)}
                            title={`${i.title} · ${timeOf(i.starts_at)}–${timeOf(i.ends_at)}`}
                            data-testid={`week-item-${i.source === 'appointment' ? i.id : `b${i.id}`}`}
                          >
                            <b className="num">{timeOf(i.starts_at)}</b>
                            <span>{i.title}</span>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )
        )}
      </Card>

      {open && (
        <Modal
          title="ميعاد جديد"
          sub="لو اخترت قاعة، بيتحجز الوقت فيها — وأي تعارض بيترفض"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="appt-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'حفظ الميعاد'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error" data-testid="appt-error">{error}</div>}
          <div className="form-grid">
            <Field label="عنوان الميعاد" span>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus data-testid="appt-title" />
            </Field>
            <Field label="اسم الزائر">
              <input className="input" value={form.visitorName} onChange={(e) => setForm({ ...form, visitorName: e.target.value })} />
            </Field>
            <Field label="الموبايل">
              <input className="input num" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="الجهة">
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </Field>
            <Field label="التاريخ">
              <input className="input num" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="وقت البداية">
              <input className="input num" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </Field>
            <Field label="المدة (دقيقة)">
              <select className="select" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })}>
                {['15', '30', '45', '60', '90', '120'].map((d) => (
                  <option key={d} value={d}>{d} دقيقة</option>
                ))}
              </select>
            </Field>
            <Field label="المضيف">
              <select className="select" value={form.hostStaffId} onChange={(e) => setForm({ ...form, hostStaffId: e.target.value })}>
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="القاعة">
              <select className="select" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
                <option value="">بدون قاعة</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} — {r.floor}</option>
                ))}
              </select>
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {moving && (
        <Modal
          title="نقل الميعاد"
          sub={`${moving.title} — من ${timeOf(moving.starts_at)} لـ ${timeOf(moving.ends_at)}`}
          onClose={() => setMoving(null)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submitMove()} disabled={saving} data-testid="resched-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'نقل الميعاد'}
              </button>
              <button className="btn" onClick={() => setMoving(null)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error" data-testid="resched-error">{error}</div>}
          <div className="form-grid">
            <Field label="التاريخ الجديد">
              <input className="input num" type="date" value={moveForm.date} onChange={(e) => setMoveForm({ ...moveForm, date: e.target.value })} data-testid="resched-date" />
            </Field>
            <Field label="وقت البداية الجديد">
              <input className="input num" type="time" value={moveForm.startTime} onChange={(e) => setMoveForm({ ...moveForm, startTime: e.target.value })} data-testid="resched-time" />
            </Field>
          </div>
          <div className="hint-line">
            <Icon name="warning" size={14} />
            لو المضيف أو القاعة مشغولين في الوقت الجديد، النقل بيترفض من قاعدة البيانات.
          </div>
        </Modal>
      )}
    </div>
  );
}
