import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { AppInfo, PreReg, Room, Settings, Staff, Visitor } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, PrintDialog, Segmented, useToast } from '../components/Ui';
import { PreRegCard, VisitorBadge } from '../components/Badge';
import { Icon } from '../components/Icon';
import {
  PREREG_STATUS_LABEL, PREREG_STATUS_TONE, PURPOSES, clockTime, dateKey, humanDuration,
  longDate, minutesSince, relativeDay, timeOf,
} from '../lib/format';
import { copyText } from '../lib/clipboard';

type Scope = 'inside' | 'day' | 'all';

const emptyForm = {
  name: '', phone: '', company: '', purpose: PURPOSES[0], hostStaffId: '', roomId: '', note: '',
};

export default function Visitors({ onChanged }: { onChanged: () => void }) {
  const [scope, setScope] = useState<Scope>('inside');
  const [rows, setRows] = useState<Visitor[] | null>(null);
  const [preRegs, setPreRegs] = useState<PreReg[]>([]);
  const [q, setQ] = useState('');
  const [code, setCode] = useState('');
  const [staff, setStaff] = useState<Staff[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);

  const [open, setOpen] = useState(false);
  const [preOpen, setPreOpen] = useState(false);
  const [badge, setBadge] = useState<Visitor | null>(null);
  const [card, setCard] = useState<PreReg | null>(null);
  const [notify, setNotify] = useState<{ visitor: Visitor; message: string } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState(emptyForm);
  const [preForm, setPreForm] = useState({
    visitorName: '', phone: '', company: '', purpose: PURPOSES[0],
    hostStaffId: '', roomId: '', date: dateKey(), time: '10:00', note: '',
  });

  const load = useCallback(async () => {
    setRows(await call<Visitor[]>('visitors.list', {
      scope, q, date: dateKey(), from: dateKey(new Date(Date.now() - 30 * 86400000)),
    }));
    setPreRegs(await call<PreReg[]>('prereg.list', { scope: 'pending' }));
  }, [scope, q]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
    void call<Room[]>('rooms.list').then(setRooms);
    void call<AppInfo>('app.info').then((i) => setSettings(i.settings));
  }, []);

  useEffect(() => {
    const handler = () => {
      setError('');
      setOpen(true);
    };
    window.addEventListener('hudoor:new-visitor', handler);
    return () => window.removeEventListener('hudoor:new-visitor', handler);
  }, []);

  const afterCheckIn = async (v: Visitor, extra?: string) => {
    push(`تم تسجيل الدخول — شارة ${v.badge_no}${v.notification ? ` · اتبعت إشعار لـ ${v.notification.host_name}` : ''}`);
    if (extra) push(extra);
    setBadge(v);
    await load();
    onChanged();
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await call<Visitor>('visitors.checkIn', {
        ...form,
        hostStaffId: form.hostStaffId || null,
        roomId: form.roomId || null,
      });
      setOpen(false);
      setForm(emptyForm);
      await afterCheckIn(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const submitCode = async () => {
    if (!code.trim()) return;
    setSaving(true);
    try {
      const res = await call<Visitor>('visitors.checkInByCode', { code });
      setCode('');
      await afterCheckIn(res);
    } catch (err) {
      push((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const submitPre = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await call<PreReg>('prereg.create', {
        ...preForm,
        hostStaffId: preForm.hostStaffId || null,
        roomId: preForm.roomId || null,
      });
      setPreOpen(false);
      setPreForm({ ...preForm, visitorName: '', phone: '', company: '', note: '' });
      setCard(res);
      push(`اتعمل تسجيل مسبق — كود ${res.code}`);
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

  const openBadge = async (v: Visitor) => {
    setBadge(v);
    try {
      await call('visitors.markBadge', { id: v.id });
      await load();
    } catch {
      /* the badge still shows */
    }
  };

  const notifyHost = async (v: Visitor) => {
    try {
      const res = await call<{ message: string; host_name: string }>('visitors.notifyHost', { id: v.id });
      setNotify({ visitor: v, message: res.message });
      await load();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const preregCheckIn = async (p: PreReg) => {
    try {
      const res = await call<Visitor>('prereg.checkIn', { id: p.id });
      await afterCheckIn(res);
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const cancelPre = async (p: PreReg) => {
    try {
      await call('prereg.cancel', { id: p.id });
      push('تم إلغاء التسجيل المسبق');
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const copyVisitorMessage = async (p: PreReg) => {
    const text = `أهلاً ${p.visitor_name}، زيارتك لـ ${settings?.orgName ?? 'المبنى'} متسجلة يوم ${longDate(p.expected_at)} الساعة ${clockTime(p.expected_at)}.\nكود الدخول: ${p.code}\nاعرض الكود أو الـ QR في الاستقبال.`;
    const ok = await copyText(text);
    push(ok ? 'تم نسخ رسالة الزائر' : 'مش قادر أنسخ — انسخ الكود يدوي', ok ? 'ok' : 'error');
  };

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12, flexWrap: 'wrap' }}>
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'inside', label: 'داخل المبنى' },
              { value: 'day', label: 'زوار اليوم' },
              { value: 'all', label: 'آخر ٣٠ يوم' },
            ]}
          />
          <div className="search-box" style={{ marginInlineStart: 'auto', width: 240 }}>
            <Icon name="search" size={16} />
            <input
              className="input"
              placeholder="بحث بالاسم أو الشارة أو الموبايل"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <button className="btn" onClick={() => { setError(''); setPreOpen(true); }} data-testid="visitors-prereg">
            <Icon name="qr" size={16} />
            تسجيل مسبق
          </button>
          <button
            className="btn btn-primary"
            onClick={() => { setError(''); setOpen(true); }}
            data-testid="visitors-new"
          >
            <Icon name="plus" size={17} />
            تسجيل زائر
          </button>
        </div>

        <div className="code-strip">
          <div className="code-strip-label">
            <Icon name="qr" size={17} />
            <div>
              <strong>تسجيل وصول بالكود</strong>
              <span>الزائر اللي عنده تسجيل مسبق بيدّي الكود، والوصول بيتسجل في ثانية</span>
            </div>
          </div>
          <input
            className="input num code-input"
            placeholder="HR-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && void submitCode()}
            data-testid="code-input"
          />
          <button className="btn btn-primary" onClick={() => void submitCode()} disabled={saving || !code.trim()} data-testid="code-submit">
            <Icon name="check" size={16} />
            تسجيل الوصول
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
                  const mins = inside
                    ? minutesSince(v.check_in)
                    : Math.round((new Date(v.check_out!).getTime() - new Date(v.check_in).getTime()) / 60000);
                  return (
                    <tr key={v.id}>
                      <td>
                        <span className="badge-no num">{v.badge_no}</span>
                      </td>
                      <td>
                        <div className="cell-strong">{v.name}</div>
                        <div className="cell-sub num">
                          {v.phone || '—'}
                          {v.pre_reg_id ? ' · تسجيل مسبق' : ''}
                          {v.badge_printed_at ? ' · الشارة اتطبع' : ''}
                        </div>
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
                            <>
                              <button className="btn btn-sm" onClick={() => void checkOut(v)} data-testid={`checkout-${v.id}`}>
                                تسجيل خروج
                              </button>
                              <button className="btn btn-quiet btn-sm" onClick={() => void openBadge(v)} title="طباعة الشارة">
                                <Icon name="badge" size={15} />
                              </button>
                              {v.host_staff_id && (
                                <button className="btn btn-quiet btn-sm" onClick={() => void notifyHost(v)} title="إشعار المضيف">
                                  <Icon name="bell" size={15} />
                                </button>
                              )}
                            </>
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

      <Card
        title="التسجيل المسبق"
        sub={preRegs.length ? `${preRegs.length} زائر متوقع — كل واحد عنده كود و QR` : 'مفيش زوار متوقعين'}
        action={
          <button className="btn btn-sm" onClick={() => { setError(''); setPreOpen(true); }}>
            <Icon name="plus" size={15} />
            تسجيل مسبق
          </button>
        }
      >
        {preRegs.length === 0 ? (
          <Empty icon="qr" title="مفيش تسجيلات مسبقة قادمة" hint="سجّل زائر مسبقًا وابعتله الكود قبل ما يجي" />
        ) : (
          <div className="prereg-list">
            {preRegs.map((p) => (
              <div className="prereg-row" key={p.id}>
                <div className="pre-code-chip num" data-testid={`prereg-${p.id}`}>{p.code}</div>
                <div className="who">
                  <strong>{p.visitor_name}</strong>
                  <span>
                    {relativeDay(p.expected_at.slice(0, 10))} · {clockTime(p.expected_at)}
                    {p.host_name ? ` · مع ${p.host_name}` : ''}
                    {p.room_name ? ` · ${p.room_name}` : ''}
                  </span>
                </div>
                <span className={`pill ${PREREG_STATUS_TONE[p.status]}`}>{PREREG_STATUS_LABEL[p.status]}</span>
                <div className="cell-actions">
                  <button className="btn btn-sm btn-primary" onClick={() => void preregCheckIn(p)} data-testid={`prereg-in-${p.id}`}>
                    تسجيل وصول
                  </button>
                  <button className="btn btn-sm" onClick={() => setCard(p)}>
                    البطاقة
                  </button>
                  <button className="btn btn-quiet btn-sm" onClick={() => void cancelPre(p)} title="إلغاء">
                    <Icon name="close" size={15} />
                  </button>
                </div>
              </div>
            ))}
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
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} data-testid="visitor-company" />
            </Field>
            <Field label="الغرض">
              <select className="select" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}>
                {PURPOSES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="المضيف">
              <select className="select" value={form.hostStaffId} onChange={(e) => setForm({ ...form, hostStaffId: e.target.value })} data-testid="visitor-host">
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {s.role}</option>
                ))}
              </select>
            </Field>
            <Field label="القاعة">
              <select className="select" value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })} data-testid="visitor-room">
                <option value="">بدون</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </div>
          <div className="hint-line">
            <Icon name="bell" size={14} />
            لو اخترت مضيف، هيتعمله إشعار على طول إن الزائر وصل.
          </div>
        </Modal>
      )}

      {preOpen && (
        <Modal
          title="تسجيل مسبق لزائر"
          sub="بيتولّد كود و QR، وتبعتهم للزائر قبل ما يجي"
          onClose={() => setPreOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submitPre()} disabled={saving} data-testid="prereg-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'تسجيل وإصدار الكود'}
              </button>
              <button className="btn" onClick={() => setPreOpen(false)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
          <div className="form-grid">
            <Field label="اسم الزائر">
              <input className="input" value={preForm.visitorName} onChange={(e) => setPreForm({ ...preForm, visitorName: e.target.value })} autoFocus data-testid="prereg-name" />
            </Field>
            <Field label="الموبايل">
              <input className="input num" value={preForm.phone} onChange={(e) => setPreForm({ ...preForm, phone: e.target.value })} />
            </Field>
            <Field label="الجهة">
              <input className="input" value={preForm.company} onChange={(e) => setPreForm({ ...preForm, company: e.target.value })} />
            </Field>
            <Field label="الغرض">
              <select className="select" value={preForm.purpose} onChange={(e) => setPreForm({ ...preForm, purpose: e.target.value })}>
                {PURPOSES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="تاريخ الزيارة">
              <input className="input num" type="date" value={preForm.date} onChange={(e) => setPreForm({ ...preForm, date: e.target.value })} />
            </Field>
            <Field label="الوقت المتوقع">
              <input className="input num" type="time" value={preForm.time} onChange={(e) => setPreForm({ ...preForm, time: e.target.value })} />
            </Field>
            <Field label="المضيف">
              <select className="select" value={preForm.hostStaffId} onChange={(e) => setPreForm({ ...preForm, hostStaffId: e.target.value })}>
                <option value="">بدون</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="القاعة">
              <select className="select" value={preForm.roomId} onChange={(e) => setPreForm({ ...preForm, roomId: e.target.value })}>
                <option value="">بدون</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={preForm.note} onChange={(e) => setPreForm({ ...preForm, note: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {badge && settings && (
        <PrintDialog
          title="شارة الزائر"
          sub={`${badge.name} — شارة ${settings.badgePrefix}-${badge.badge_no}`}
          onClose={() => setBadge(null)}
          testId="badge-dialog"
        >
          <VisitorBadge visitor={badge} settings={settings} />
        </PrintDialog>
      )}

      {card && settings && (
        <PrintDialog
          title="بطاقة الدخول المسبق"
          sub={`${card.visitor_name} — كود ${card.code}`}
          onClose={() => setCard(null)}
          testId="prereg-card-dialog"
        >
          <div className="card-actions">
            <button className="btn btn-sm" onClick={() => void copyText(card.code).then((ok) => push(ok ? 'تم نسخ الكود' : 'مش قادر أنسخ', ok ? 'ok' : 'error'))}>
              <Icon name="copy" size={15} />
              نسخ الكود
            </button>
            <button className="btn btn-sm" onClick={() => void copyVisitorMessage(card)}>
              <Icon name="copy" size={15} />
              نسخ رسالة للزائر
            </button>
          </div>
          <PreRegCard preReg={card} settings={settings} />
        </PrintDialog>
      )}

      {notify && (
        <Modal
          title="إشعار المضيف"
          sub={`${notify.visitor.host_name} — ${notify.visitor.name}`}
          onClose={() => setNotify(null)}
          footer={
            <>
              <button
                className="btn btn-primary"
                onClick={() => void copyText(notify.message).then((ok) => {
                  push(ok ? 'تم نسخ الرسالة' : 'مش قادر أنسخ', ok ? 'ok' : 'error');
                  setNotify(null);
                })}
              >
                <Icon name="copy" size={16} />
                نسخ الرسالة
              </button>
              <button className="btn" onClick={() => setNotify(null)}>إغلاق</button>
            </>
          }
        >
          <p className="muted-line">الإشعار اتسجل في جرس الإشعارات. دي الرسالة الجاهزة لو حبيت تبعت للمضيف على واتساب أو إيميل:</p>
          <div className="message-box" data-testid="notify-message">{notify.message}</div>
          <div className="hint-line">
            <Icon name="clock" size={14} />
            اتسجل إشعار للمضيف الساعة <span className="num">{timeOf(notify.visitor.check_in)}</span>
          </div>
        </Modal>
      )}
    </div>
  );
}
