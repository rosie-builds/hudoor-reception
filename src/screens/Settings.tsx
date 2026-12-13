import { useCallback, useEffect, useState } from 'react';
import { call, exportBackup, importBackup, openDataFolder } from '../lib/api';
import type { AppInfo } from '../lib/types';
import { Card, Field, Loading, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';

export default function SettingsScreen({ onSaved }: { onSaved: () => void }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [form, setForm] = useState({ orgName: '', deskLabel: '', workStart: '08:00', workEnd: '20:00', badgePrefix: 'V', badgeNote: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { push } = useToast();

  const load = useCallback(async () => {
    const data = await call<AppInfo>('app.info');
    setInfo(data);
    setForm({
      orgName: data.settings.orgName,
      deskLabel: data.settings.deskLabel,
      workStart: data.settings.workStart,
      workEnd: data.settings.workEnd,
      badgePrefix: data.settings.badgePrefix,
      badgeNote: data.settings.badgeNote,
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await call('settings.update', form);
      push('تم حفظ الإعدادات');
      await load();
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const doExport = async () => {
    const res = await exportBackup();
    if (res.ok && res.data && !res.data.canceled) push(`تم حفظ النسخة: ${res.data.path}`);
  };

  const doImport = async () => {
    const res = await importBackup();
    if (!res.ok) {
      push(res.error || 'فشل الاستيراد', 'error');
      return;
    }
    if (res.data && !res.data.canceled) {
      push('تم استيراد النسخة');
      await load();
      onSaved();
    }
  };

  const seed = async () => {
    await call('demo.seed');
    push('تم تحميل بيانات تجريبية');
    await load();
    onSaved();
  };

  const reset = async () => {
    await call('demo.reset');
    push('تم مسح كل البيانات');
    await load();
    onSaved();
  };

  if (!info) return <Card><Loading /></Card>;

  return (
    <div className="settings-grid">
      <Card title="بيانات الجهة" sub="بتظهر في الهيدر والتقارير المطبوعة">
        {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
        <div className="form-grid">
          <Field label="اسم الجهة" span>
            <input className="input" value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} />
          </Field>
          <Field label="اسم مكتب الاستقبال" span>
            <input className="input" value={form.deskLabel} onChange={(e) => setForm({ ...form, deskLabel: e.target.value })} />
          </Field>
          <Field label="بداية وقت العمل">
            <input className="input num" type="time" value={form.workStart} onChange={(e) => setForm({ ...form, workStart: e.target.value })} />
          </Field>
          <Field label="نهاية وقت العمل">
            <input className="input num" type="time" value={form.workEnd} onChange={(e) => setForm({ ...form, workEnd: e.target.value })} />
          </Field>
          <Field label="بادئة الشارة">
            <input className="input num" value={form.badgePrefix} onChange={(e) => setForm({ ...form, badgePrefix: e.target.value })} />
          </Field>
          <Field label="ملاحظة أسفل الشارة المطبوعة" span>
            <input className="input" value={form.badgeNote} onChange={(e) => setForm({ ...form, badgeNote: e.target.value })} />
          </Field>
        </div>
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving} data-testid="settings-save">
            <Icon name="check" size={16} />
            {saving ? 'بنحفظ…' : 'حفظ الإعدادات'}
          </button>
        </div>
      </Card>

      <div className="stack">
        <Card title="النسخ الاحتياطي" sub="ملف JSON واحد فيه كل حاجة — يشتغل على أي جهاز">
          <div className="setting-row">
            <div className="avatar copper">
              <Icon name="download" size={16} />
            </div>
            <div className="txt">
              <strong>تصدير نسخة</strong>
              <span>بيتحفظ على جهازك بالتاريخ والوقت</span>
            </div>
            <button className="btn btn-sm" onClick={() => void doExport()} data-testid="settings-export">
              تصدير
            </button>
          </div>
          <div className="setting-row">
            <div className="avatar copper">
              <Icon name="upload" size={16} />
            </div>
            <div className="txt">
              <strong>استيراد نسخة</strong>
              <span>بيستبدل البيانات الحالية بالنسخة المختارة</span>
            </div>
            <button className="btn btn-sm" onClick={() => void doImport()}>
              استيراد
            </button>
          </div>
          <div className="setting-row">
            <div className="avatar">
              <Icon name="folder" size={16} />
            </div>
            <div className="txt">
              <strong>مجلد البيانات</strong>
              <span>قاعدة البيانات بتتخزن محليًا على الجهاز</span>
            </div>
            <button className="btn btn-sm" onClick={() => void openDataFolder()}>
              فتح
            </button>
          </div>
        </Card>

        <Card title="بيانات تجريبية" sub="للعرض والتجربة على جهاز جديد">
          <div className="setting-row">
            <div className="txt">
              <strong>تحميل يوم كامل</strong>
              <span>موظفين، قاعات، مواعيد، زوار وشيفتات</span>
            </div>
            <button className="btn btn-sm" onClick={() => void seed()} data-testid="settings-seed">
              تحميل
            </button>
          </div>
          <div className="setting-row">
            <div className="txt">
              <strong>مسح كل البيانات</strong>
              <span>بيمسح الجداول كلها — خد نسخة الأول</span>
            </div>
            <button className="btn btn-sm btn-danger" onClick={() => void reset()}>
              مسح
            </button>
          </div>
        </Card>

        <Card title="عن البرنامج">
          <div className="setting-row">
            <div className="txt">
              <strong>حضور {info.version}</strong>
              <span className="num">SQLite {info.sqlite} · قاعدة بيانات محلية بدون إنترنت</span>
            </div>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <span className="pill ink num">{info.counts.visitors} زائر مسجل</span>
            <span className="pill ink num">{info.counts.appointments} ميعاد</span>
            <span className="pill ink num">{info.counts.bookings} حجز</span>
            <span className="pill ink num">{info.counts.rooms} قاعة</span>
            <span className="pill ink num">{info.counts.staff} موظف</span>
            <span className="pill ink num">{info.counts.parcels} طرد في الأمانة</span>
            <span className="pill ink num">{info.counts.prereg} تسجيل مسبق</span>
          </div>
        </Card>
      </div>
    </div>
  );
}
