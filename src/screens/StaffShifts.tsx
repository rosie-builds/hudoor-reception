import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { Handover, ShiftKind, ShiftLogEntry, ShiftWeek, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import {
  SHIFT_HOURS, SHIFT_LABEL, dateKey, longDate, parseLocal, relativeDay, timeOf,
} from '../lib/format';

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

const LOG_ICON: Record<string, 'visitors' | 'door' | 'parcel' | 'handover' | 'note' | 'warning'> = {
  visitor_in: 'visitors',
  visitor_out: 'door',
  parcel_in: 'parcel',
  parcel_out: 'parcel',
  handover: 'handover',
  note: 'note',
  incident: 'warning',
  maintenance: 'warning',
  other: 'note',
};

export default function StaffShifts() {
  const [start, setStart] = useState(weekStart());
  const [week, setWeek] = useState<ShiftWeek | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [now, setNow] = useState<{ day: string; kind: ShiftKind; window: [string, string]; onDuty: Staff[] } | null>(null);
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [log, setLog] = useState<ShiftLogEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();
  const [form, setForm] = useState({ name: '', role: 'استقبال', department: 'الاستقبال', phone: '' });
  const [handoverForm, setHandoverForm] = useState({ fromStaffId: '', toStaffId: '', body: '' });

  const load = useCallback(async () => {
    setWeek(await call<ShiftWeek>('shifts.week', { startDate: start }));
    setStaff(await call<Staff[]>('staff.list'));
    const live = await call<{ day: string; kind: ShiftKind; window: [string, string]; onDuty: Staff[] }>('shifts.now');
    setNow(live);
    setHandovers(await call<Handover[]>('handovers.list', {}));
    setLog((await call<{ entries: ShiftLogEntry[] }>('shiftlog')).entries);
    setHandoverForm((f) => ({
      ...f,
      fromStaffId: f.fromStaffId || (live.onDuty[0] ? String(live.onDuty[0].id) : ''),
    }));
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

  const submitHandover = async () => {
    setSaving(true);
    try {
      await call('handovers.create', {
        fromStaffId: handoverForm.fromStaffId || null,
        toStaffId: handoverForm.toStaffId || null,
        body: handoverForm.body,
      });
      push('تم تسجيل تسليم الشيفت');
      setHandoverForm({ ...handoverForm, body: '' });
      await load();
    } catch (err) {
      push((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const ack = async (h: Handover) => {
    try {
      await call('handovers.ack', { id: h.id, staffId: staff.find((s) => s.on_shift_now)?.id || null });
      push('تم تأكيد استلام الشيفت');
      await load();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const shiftMap = new Map((week?.shifts || []).map((s) => [`${s.staff_id}:${s.day}`, s.kind]));
  const onNow = staff.filter((s) => s.on_shift_now);
  const today = dateKey();
  const pendingHandovers = handovers.filter((h) => !h.ack_at);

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
              <button className="btn btn-sm" onClick={() => setStart(weekStart())}>الأسبوع الحالي</button>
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
                    {week.days.map((d, i) => (
                      <th key={d} className={d === today ? 'today' : ''}>
                        {['السبت', 'الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'][i]}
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
          <Card
            title="مناوبين على الاستقبال الآن"
            sub={now ? `شيفت ${SHIFT_LABEL[now.kind]} · ${now.window[0]} — ${now.window[1] === '24:00' ? '12ص' : now.window[1]}` : ''}
          >
            {onNow.length === 0 ? (
              <Empty icon="shifts" title="مفيش حد مسجل في الشيفت الحالي" hint="وزّع شيفتات الأسبوع من الجدول" />
            ) : (
              onNow.map((s) => (
                <div className="staff-row" key={s.id} data-testid={`on-duty-${s.id}`}>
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
            title="تسليم الشيفت"
            sub="اكتب اللي الشيفت الجاي محتاج يعرفه — بيتسجل باسمك ووقته"
            action={pendingHandovers.length > 0 ? <span className="pill rose num">{pendingHandovers.length} مستني تأكيد</span> : undefined}
          >
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <Field label="مسلّم من">
                <select className="select" value={handoverForm.fromStaffId} onChange={(e) => setHandoverForm({ ...handoverForm, fromStaffId: e.target.value })}>
                  <option value="">—</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="مستلم لـ">
                <select className="select" value={handoverForm.toStaffId} onChange={(e) => setHandoverForm({ ...handoverForm, toStaffId: e.target.value })} data-testid="handover-to">
                  <option value="">—</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            <textarea
              className="input"
              placeholder="مثال: تكييف غرفة المقابلات بايظ، الصيانة جاية بعد الضهر. طردين لسه في الأمانة."
              value={handoverForm.body}
              onChange={(e) => setHandoverForm({ ...handoverForm, body: e.target.value })}
              data-testid="handover-body"
            />
            <div style={{ marginTop: 10 }}>
              <button
                className="btn btn-primary"
                onClick={() => void submitHandover()}
                disabled={saving || !handoverForm.body.trim()}
                data-testid="handover-submit"
              >
                <Icon name="handover" size={16} />
                {saving ? 'بنحفظ…' : 'تسجيل التسليم'}
              </button>
            </div>

            <div className="handover-list">
              {handovers.slice(0, 5).map((h) => (
                <div className={`handover-item ${h.ack_at ? 'acked' : ''}`} key={h.id}>
                  <div className="hi-head">
                    <span className="pill ink">{SHIFT_LABEL[h.shift_kind]}</span>
                    <strong className="num">
                      من {h.from_name || '—'} إلى {h.to_name || '—'}
                    </strong>
                    <span className="cell-sub num">{relativeDay(h.day)} · {timeOf(h.created_at)}</span>
                    {h.ack_at ? (
                      <span className="pill sage"><Icon name="check" size={12} /> اتأكد</span>
                    ) : (
                      <button className="btn btn-sm" onClick={() => void ack(h)} data-testid={`ack-${h.id}`}>استلمت</button>
                    )}
                  </div>
                  <p>{h.body}</p>
                </div>
              ))}
              {handovers.length === 0 && <div className="cell-sub">مفيش تسليمات مسجلة</div>}
            </div>
          </Card>
        </div>
      </div>

      <div className="dash-grid">
        <Card title="سجل الشيفت" sub="كل اللي حصل على الاستقبال النهاردة — زوار، طرود، ملاحظات">
          <div className="log-list">
            {log.length === 0 ? (
              <Empty icon="note" title="مفيش حركة النهاردة" />
            ) : (
              log.map((e, i) => (
                <div className={`log-item ${e.kind}`} key={`${e.at}-${i}`}>
                  <span className="log-icon">
                    <Icon name={LOG_ICON[e.kind] || 'note'} size={15} />
                  </span>
                  <span className="log-time num">{timeOf(e.at)}</span>
                  <span className="log-text">{e.text}</span>
                </div>
              ))
            )}
          </div>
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
              <button className="btn" onClick={() => setOpen(false)}>إلغاء</button>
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
