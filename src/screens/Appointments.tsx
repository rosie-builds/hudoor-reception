import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { Appointment, ApptStatus, Room, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, Segmented, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { APPT_STATUS_LABEL, APPT_STATUS_TONE, clockTime, dateKey, longDate } from '../lib/format';

type Filter = 'all' | ApptStatus;

export default function Appointments({ onChanged }: { onChanged: () => void }) {
  const [day, setDay] = useState(dateKey());
  const [filter, setFilter] = useState<Filter>('all');
  const [rows, setRows] = useState<Appointment[] | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    title: '',
    visitorName: '',
    phone: '',
    company: '',
    date: dateKey(),
    startTime: '10:00',
    duration: '30',
    hostStaffId: '',
    roomId: '',
    note: '',
  });

  const load = useCallback(async () => {
    setRows(await call<Appointment[]>('appointments.list', { date: day, status: filter }));
  }, [day, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
    void call<Room[]>('rooms.list', { date: day }).then(setRooms);
  }, [day]);

  const setStatus = async (a: Appointment, status: ApptStatus) => {
    try {
      await call('appointments.setStatus', { id: a.id, status });
      push(`«${a.title}» — ${APPT_STATUS_LABEL[status]}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const checkIn = async (a: Appointment) => {
    try {
      const res = await call<{ badge_no: number }>('visitors.checkIn', {
        name: a.visitor_name,
        phone: a.phone,
        company: a.company,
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

  const remove = async (a: Appointment) => {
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

  const counts = rows
    ? {
        all: rows.length,
        pending: rows.filter((r) => r.status === 'pending').length,
        arrived: rows.filter((r) => r.status === 'arrived').length,
        done: rows.filter((r) => r.status === 'done').length,
      }
    : { all: 0, pending: 0, arrived: 0, done: 0 };

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12, flexWrap: 'wrap' }}>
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
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <span className="pill ink num">{longDate(day)}</span>
            <input className="input num" type="date" value={day} onChange={(e) => setDay(e.target.value || dateKey())} style={{ width: 165 }} />
            <button
              className="btn btn-primary"
              onClick={() => {
                setError('');
                setForm({ ...form, date: day });
                setOpen(true);
              }}
              data-testid="appt-new"
            >
              <Icon name="plus" size={17} />
              ميعاد جديد
            </button>
          </div>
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
                            <button className="btn btn-sm" onClick={() => void checkIn(a)}>
                              تسجيل حضور
                            </button>
                            <button className="btn btn-quiet btn-sm" onClick={() => void setStatus(a, 'no_show')}>
                              لم يحضر
                            </button>
                          </>
                        )}
                        {a.status === 'arrived' && (
                          <button className="btn btn-sm" onClick={() => void setStatus(a, 'done')}>
                            إنهاء
                          </button>
                        )}
                        {(a.status === 'pending' || a.status === 'arrived') && (
                          <button className="btn btn-quiet btn-sm" onClick={() => void setStatus(a, 'canceled')}>
                            إلغاء
                          </button>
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
      </Card>

      {open && (
        <Modal
          title="ميعاد جديد"
          sub="لو اخترت قاعة، بيتحجز الوقت فيها تلقائيًا"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="appt-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'حفظ الميعاد'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>
                إلغاء
              </button>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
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
                  <option key={d} value={d}>
                    {d} دقيقة
                  </option>
                ))}
              </select>
            </Field>
            <Field label="المضيف">
              <select className="select" value={form.hostStaffId} onChange={(e) => setForm({ ...form, hostStaffId: e.target.value })}>
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="القاعة">
              <select className="select" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
                <option value="">بدون قاعة</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.floor}
                  </option>
                ))}
              </select>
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
