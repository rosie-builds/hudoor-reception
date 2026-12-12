import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { ShiftKind, ShiftWeek, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { SHIFT_HOURS, SHIFT_LABEL, dateKey, longDate, parseLocal } from '../lib/format';

const CYCLE: ShiftKind[] = ['morning', 'evening', 'night', 'off'];

function weekStart(day = dateKey()): string {
  const d = parseLocal(`${day}T00:00:00`);
  const back = (d.getDay() + 1) % 7; // Egyptian week starts on Saturday
  d.setDate(d.getDate() - back);
  return dateKey(d);
}

function shiftWeek(day: string, delta: number): string {
  const d = parseLocal(`${day}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return dateKey(d);
}

export default function StaffShifts() {
  const [start, setStart] = useState(weekStart());
  const [week, setWeek] = useState<ShiftWeek | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();
  const [form, setForm] = useState({ name: '', role: 'استقبال', department: 'الاستقبال', phone: '' });

  const load = useCallback(async () => {
    setWeek(await call<ShiftWeek>('shifts.week', { startDate: start }));
    setStaff(await call<Staff[]>('staff.list'));
  }, [start]);

  useEffect(() => {
    void load();
  }, [load]);

  const cycle = async (staffId: number, day: string, current: ShiftKind | undefined) => {
    const idx = current ? CYCLE.indexOf(current) : -1;
    const next = CYCLE[(idx + 1) % CYCLE.length];
    try {
      await call('shifts.set', { staffId, day, kind: next });
      await load();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await call('staff.create', form);
      push('تم إضافة الموظف');
      setOpen(false);
      setForm({ name: '', role: 'استقبال', department: 'الاستقبال', phone: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const shiftMap = new Map((week?.shifts || []).map((s) => [`${s.staff_id}:${s.day}`, s.kind]));
  const onNow = staff.filter((s) => s.on_shift_now);
  const today = dateKey();

  return (
    <div className="stack">
      <div className="dash-grid">
        <Card
          title="جدول الأسبوع"
          sub={week ? `من ${longDate(week.days[0])} لـ ${longDate(week.days[6])}` : ''}
          action={
            <div className="row" style={{ gap: 6 }}>
              <button className="btn btn-sm" onClick={() => setStart(shiftWeek(start, -7))} aria-label="الأسبوع السابق">
                <Icon name="arrowRight" size={15} />
              </button>
              <button className="btn btn-sm" onClick={() => setStart(weekStart())}>
                الأسبوع الحالي
              </button>
              <button className="btn btn-sm" onClick={() => setStart(shiftWeek(start, 7))} aria-label="الأسبوع التالي">
                <Icon name="arrowLeft" size={15} />
              </button>
            </div>
          }
        >
          {!week ? (
            <Loading />
          ) : week.staff.length === 0 ? (
            <Empty icon="users" title="مفيش موظفين مسجلين" hint="أضف موظف عشان تقدر توزّع الشيفتات" />
          ) : (
            <div className="table-wrap">
              <table className="shift-grid">
                <thead>
                  <tr>
                    <th>الموظف</th>
                    {week.days.map((d) => (
                      <th key={d} className={d === today ? 'today' : ''}>
                        {['السبت', 'الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'][week.days.indexOf(d)]}
                        <div className="num" style={{ fontSize: 10, opacity: 0.75 }}>
                          {parseLocal(`${d}T00:00:00`).getDate()}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {week.staff.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div className="cell-strong">{s.name}</div>
                        <div className="cell-sub">{s.role}</div>
                      </td>
                      {week.days.map((d) => {
                        const kind = shiftMap.get(`${s.id}:${d}`);
                        return (
                          <td key={d}>
                            <button
                              className={`shift-cell ${kind || 'off'}`}
                              onClick={() => void cycle(s.id, d, kind)}
                              title={`${kind ? SHIFT_LABEL[kind] : 'بدون'} — ${kind ? SHIFT_HOURS[kind] : 'اضغط للتوزيع'}`}
                            >
                              {kind ? SHIFT_LABEL[kind] : '+'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="room-hours num" style={{ marginTop: 10, gap: 14, justifyContent: 'flex-start' }}>
            <span>صباحي 8ص—4م</span>
            <span>مسائي 4م—12ص</span>
            <span>ليلي 12ص—8ص</span>
            <span>اضغط الخانة لتغيير الشيفت</span>
          </div>
        </Card>

        <div className="stack">
          <Card title="مناوبين الآن" sub={onNow.length ? `${onNow.length} موظف في الشيفت الحالي` : 'مفيش حد مسجل في الشيفت الحالي'}>
            {onNow.length === 0 ? (
              <Empty icon="shifts" title="مفيش مناوبين" hint="وزّع شيفتات الأسبوع من الجدول" />
            ) : (
              onNow.map((s) => (
                <div className="staff-row" key={s.id}>
                  <div className="avatar sage">{s.name.slice(0, 1)}</div>
                  <div className="who">
                    <strong>{s.name}</strong>
                    <span>{s.role}{s.phone ? ` · ${s.phone}` : ''}</span>
                  </div>
                  <span className="pill sage">
                    <span className="dot" />
                    {s.today_shift ? SHIFT_LABEL[s.today_shift] : 'مناوب'}
                  </span>
                </div>
              ))
            )}
          </Card>

          <Card
            title="فريق الاستقبال"
            sub={`${staff.length} موظف`}
            action={
              <button className="btn btn-sm" onClick={() => { setError(''); setOpen(true); }} data-testid="staff-new">
                <Icon name="plus" size={15} />
                موظف
              </button>
            }
          >
            {staff.length === 0 ? (
              <Empty icon="users" title="مفيش موظفين" />
            ) : (
              staff.map((s) => (
                <div className="staff-row" key={s.id}>
                  <div className={`avatar ${s.on_shift_now ? 'sage' : ''}`}>{s.name.slice(0, 1)}</div>
                  <div className="who">
                    <strong>{s.name}</strong>
                    <span>{s.role} · {s.department || 'بدون إدارة'}</span>
                  </div>
                  {s.today_shift ? (
                    <span className={`pill ${s.today_shift === 'off' ? 'muted' : 'ink'}`}>{SHIFT_LABEL[s.today_shift]}</span>
                  ) : (
                    <span className="pill muted">بدون شيفت</span>
                  )}
                </div>
              ))
            )}
          </Card>
        </div>
      </div>

      {open && (
        <Modal
          title="موظف جديد"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="staff-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'حفظ'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>
                إلغاء
              </button>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
          <div className="form-grid">
            <Field label="الاسم" span>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus data-testid="staff-name" />
            </Field>
            <Field label="الوظيفة">
              <input className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
            </Field>
            <Field label="الإدارة">
              <input className="input" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            </Field>
            <Field label="الموبايل" span>
              <input className="input num" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
