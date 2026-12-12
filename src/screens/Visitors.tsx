import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { Room, Staff, Visitor } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, Segmented, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { PURPOSES, clockTime, dateKey, humanDuration, minutesSince } from '../lib/format';

type Scope = 'inside' | 'day' | 'all';

export default function Visitors({ onChanged }: { onChanged: () => void }) {
  const [scope, setScope] = useState<Scope>('inside');
  const [rows, setRows] = useState<Visitor[] | null>(null);
  const [q, setQ] = useState('');
  const [staff, setStaff] = useState<Staff[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    name: '',
    phone: '',
    company: '',
    purpose: PURPOSES[0],
    hostStaffId: '',
    roomId: '',
    note: '',
  });

  const load = useCallback(async () => {
    const data = await call<Visitor[]>('visitors.list', { scope, q, date: dateKey(), from: dateKey(new Date(Date.now() - 30 * 86400000)) });
    setRows(data);
  }, [scope, q]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
    void call<Room[]>('rooms.list').then(setRooms);
  }, []);

  useEffect(() => {
    const handler = () => {
      setError('');
      setOpen(true);
    };
    window.addEventListener('hudoor:new-visitor', handler);
    return () => window.removeEventListener('hudoor:new-visitor', handler);
  }, []);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await call<{ badge_no: number }>('visitors.checkIn', {
        ...form,
        hostStaffId: form.hostStaffId || null,
        roomId: form.roomId || null,
      });
      push(`تم تسجيل الدخول — شارة ${res.badge_no}`);
      setOpen(false);
      setForm({ name: '', phone: '', company: '', purpose: PURPOSES[0], hostStaffId: '', roomId: '', note: '' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const checkOut = async (v: Visitor) => {
    try {
      await call('visitors.checkOut', { id: v.id });
      push(`تم تسجيل خروج ${v.name}`);
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const remove = async (v: Visitor) => {
    try {
      await call('visitors.remove', { id: v.id });
      push('تم حذف السجل');
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12 }}>
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'inside', label: 'داخل المبنى' },
              { value: 'day', label: 'زوار اليوم' },
              { value: 'all', label: 'آخر ٣٠ يوم' },
            ]}
          />
          <div className="search-box" style={{ marginInlineStart: 'auto', width: 260 }}>
            <Icon name="search" size={16} />
            <input
              className="input"
              placeholder="بحث بالاسم أو الشارة أو الموبايل"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <button
            className="btn btn-primary"
            onClick={() => {
              setError('');
              setOpen(true);
            }}
            data-testid="visitors-new"
          >
            <Icon name="plus" size={17} />
            تسجيل زائر
          </button>
        </div>

        {!rows ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty icon="visitors" title="مفيش زوار في القايمة دي" hint="جرّب تغيّر التاب أو تسجّل زائر جديد" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>الشارة</th>
                  <th>الزائر</th>
                  <th>الجهة</th>
                  <th>الغرض</th>
                  <th>المضيف</th>
                  <th>القاعة</th>
                  <th>الدخول</th>
                  <th>المدة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => {
                  const inside = !v.check_out;
                  const mins = inside ? minutesSince(v.check_in) : Math.round((new Date(v.check_out!).getTime() - new Date(v.check_in).getTime()) / 60000);
                  return (
                    <tr key={v.id}>
                      <td>
                        <span className="badge-no num">{v.badge_no}</span>
                      </td>
                      <td>
                        <div className="cell-strong">{v.name}</div>
                        {v.phone && <div className="cell-sub num">{v.phone}</div>}
                      </td>
                      <td className="cell-sub">{v.company || '—'}</td>
                      <td>
                        <span className="pill ink">{v.purpose}</span>
                      </td>
                      <td className="cell-sub">{v.host_name || '—'}</td>
                      <td className="cell-sub">{v.room_name || '—'}</td>
                      <td className="nowrap num">{clockTime(v.check_in)}</td>
                      <td className="nowrap">
                        {inside ? (
                          <span className="pill sage">
                            <span className="dot" /> {humanDuration(mins)}
                          </span>
                        ) : (
                          <span className="cell-sub num">{humanDuration(mins)}</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-actions">
                          {inside ? (
                            <button className="btn btn-sm" onClick={() => void checkOut(v)}>
                              تسجيل خروج
                            </button>
                          ) : (
                            <button className="btn btn-quiet btn-sm" onClick={() => void remove(v)} title="حذف السجل">
                              <Icon name="trash" size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {open && (
        <Modal
          title="تسجيل زائر جديد"
          sub="الدخول بيتسجل بالوقت الحالي، والشارة بتتحدد تلقائيًا"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="visitor-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'تسجيل الدخول'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>
                إلغاء
              </button>
              <div className="spacer" />
              <span className="pill copper">
                <Icon name="clock" size={13} />
                <span className="num">{clockTime(new Date().toISOString().slice(0, 19))}</span>
              </span>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
          <div className="form-grid">
            <Field label="اسم الزائر">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus data-testid="visitor-name" />
            </Field>
            <Field label="الموبايل">
              <input className="input num" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="الجهة / الشركة">
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </Field>
            <Field label="الغرض">
              <select className="select" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}>
                {PURPOSES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="المضيف">
              <select className="select" value={form.hostStaffId} onChange={(e) => setForm({ ...form, hostStaffId: e.target.value })}>
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.role}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="القاعة">
              <select className="select" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
                <option value="">بدون</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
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
