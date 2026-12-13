import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { Parcel, Staff } from '../lib/types';
import { Card, Empty, Field, Loading, Modal, Segmented, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { clockTime, humanDuration, minutesSince, relativeDay, timeOf } from '../lib/format';

type Scope = 'waiting' | 'today' | 'all';

export default function Parcels({ onChanged }: { onChanged: () => void }) {
  const [scope, setScope] = useState<Scope>('waiting');
  const [rows, setRows] = useState<Parcel[] | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [open, setOpen] = useState(false);
  const [collecting, setCollecting] = useState<Parcel | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { push } = useToast();

  const [form, setForm] = useState({
    courier: '', company: '', recipientName: '', recipientStaffId: '', description: '', note: '',
  });
  const [collect, setCollect] = useState({ collectedBy: '', collectedPhone: '', note: '' });

  const load = useCallback(async () => {
    setRows(await call<Parcel[]>('parcels.list', { scope }));
  }, [scope]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void call<Staff[]>('staff.list').then(setStaff);
  }, []);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await call<Parcel>('parcels.create', {
        ...form,
        recipientStaffId: form.recipientStaffId || null,
      });
      push(`تم تسجيل الطرد ${res.ref}${res.recipient_staff_name ? ` — اتبعت إشعار لـ ${res.recipient_staff_name}` : ''}`);
      setOpen(false);
      setForm({ courier: '', company: '', recipientName: '', recipientStaffId: '', description: '', note: '' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const doCollect = async () => {
    if (!collecting) return;
    setSaving(true);
    setError('');
    try {
      await call('parcels.collect', { id: collecting.id, ...collect });
      push(`تم تسليم الطرد ${collecting.ref} لـ ${collect.collectedBy}`);
      setCollecting(null);
      setCollect({ collectedBy: '', collectedPhone: '', note: '' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: Parcel) => {
    try {
      await call('parcels.remove', { id: p.id });
      push('تم حذف الطرد');
      await load();
      onChanged();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  const waiting = (rows || []).filter((p) => !p.collected_at).length;

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12, flexWrap: 'wrap' }}>
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'waiting', label: 'في الأمانة' },
              { value: 'today', label: 'النهاردة' },
              { value: 'all', label: 'الكل' },
            ]}
          />
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <span className="pill copper num">
              <Icon name="parcel" size={13} />
              {waiting} مستني استلام
            </span>
            <button className="btn btn-primary" onClick={() => { setError(''); setOpen(true); }} data-testid="parcel-new">
              <Icon name="plus" size={17} />
              تسجيل طرد
            </button>
          </div>
        </div>

        {!rows ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty icon="parcel" title="مفيش طرود في القايمة دي" hint="أول ما ييجي طرد سجّله وابعت إشعار للموظف" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الطرد</th>
                  <th>المستلم</th>
                  <th>وصل</th>
                  <th>الحالة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} data-testid={`parcel-row-${p.id}`}>
                    <td>
                      <span className="badge-no num">{p.ref}</span>
                    </td>
                    <td>
                      <div className="cell-strong">{p.description || 'طرد'}</div>
                      <div className="cell-sub">
                        {p.courier || '—'}
                        {p.company ? ` · ${p.company}` : ''}
                        {p.received_by_name ? ` · استلمه ${p.received_by_name}` : ''}
                      </div>
                    </td>
                    <td>
                      <div>{p.recipient_staff_name || p.recipient_name}</div>
                      {p.note && <div className="cell-sub">{p.note}</div>}
                    </td>
                    <td className="nowrap">
                      <div className="num">{clockTime(p.received_at)}</div>
                      <div className="cell-sub">{relativeDay(p.received_at.slice(0, 10))}</div>
                    </td>
                    <td>
                      {p.collected_at ? (
                        <div>
                          <span className="pill sage"><span className="dot" /> اتسلّم</span>
                          <div className="cell-sub">
                            {p.collected_by} · <span className="num">{timeOf(p.collected_at)}</span>
                          </div>
                        </div>
                      ) : (
                        <span className="pill amber">
                          <span className="dot" /> مستني · <span className="num">{humanDuration(minutesSince(p.received_at))}</span>
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="cell-actions">
                        {!p.collected_at ? (
                          <button
                            className="btn btn-sm"
                            onClick={() => {
                              setError('');
                              setCollect({ collectedBy: p.recipient_staff_name || p.recipient_name, collectedPhone: '', note: '' });
                              setCollecting(p);
                            }}
                            data-testid={`collect-${p.id}`}
                          >
                            تسليم
                          </button>
                        ) : (
                          <button className="btn btn-quiet btn-sm" onClick={() => void remove(p)} title="حذف">
                            <Icon name="trash" size={15} />
                          </button>
                        )}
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
          title="تسجيل طرد جديد"
          sub="بيتسجل بكود مرجعي، والمستلم بياخد إشعار على طول"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void submit()} disabled={saving} data-testid="parcel-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'تسجيل الطرد'}
              </button>
              <button className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
          <div className="form-grid">
            <Field label="شركة الشحن">
              <input className="input" value={form.courier} onChange={(e) => setForm({ ...form, courier: e.target.value })} placeholder="أرامكس / DHL / فيديكس" autoFocus />
            </Field>
            <Field label="الجهة المرسلة">
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </Field>
            <Field label="وصف الطرد">
              <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="ظرف مستندات، كرتونة…" data-testid="parcel-desc" />
            </Field>
            <Field label="الموظف المستلم">
              <select
                className="select"
                value={form.recipientStaffId}
                onChange={(e) => {
                  const s = staff.find((x) => String(x.id) === e.target.value);
                  setForm({ ...form, recipientStaffId: e.target.value, recipientName: s ? s.name : form.recipientName });
                }}
                data-testid="parcel-recipient"
              >
                <option value="">اختر موظف</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {s.role}</option>
                ))}
              </select>
            </Field>
            <Field label="اسم المستلم (لو مش موظف)" span>
              <input className="input" value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} />
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {collecting && (
        <Modal
          title="تسليم الطرد"
          sub={`${collecting.ref} — ${collecting.description || 'طرد'}`}
          onClose={() => setCollecting(null)}
          footer={
            <>
              <button className="btn btn-primary" onClick={() => void doCollect()} disabled={saving} data-testid="collect-submit">
                <Icon name="check" size={16} />
                {saving ? 'بنحفظ…' : 'تأكيد التسليم'}
              </button>
              <button className="btn" onClick={() => setCollecting(null)}>إلغاء</button>
            </>
          }
        >
          {error && <div className="form-error">{error}</div>}
          <div className="form-grid">
            <Field label="اسم اللي استلم">
              <input className="input" value={collect.collectedBy} onChange={(e) => setCollect({ ...collect, collectedBy: e.target.value })} autoFocus data-testid="collect-name" />
            </Field>
            <Field label="الموبايل">
              <input className="input num" value={collect.collectedPhone} onChange={(e) => setCollect({ ...collect, collectedPhone: e.target.value })} />
            </Field>
            <Field label="ملاحظات" span>
              <textarea className="input" value={collect.note} onChange={(e) => setCollect({ ...collect, note: e.target.value })} />
            </Field>
          </div>
          <div className="hint-line">
            <Icon name="clock" size={14} />
            التسليم بيتسجل بالوقت والاسم، وبيظهر في سجل الشيفت والتقارير.
          </div>
        </Modal>
      )}
    </div>
  );
}
