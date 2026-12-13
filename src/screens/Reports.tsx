import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, exportCsv, printPage } from '../lib/api';
import type { ReportRange } from '../lib/types';
import { Card, Empty, Loading, Segmented, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import {
  APPT_STATUS_LABEL, addDaysKey, clockNow, dateKey, humanDuration, longDate, shortDate,
} from '../lib/format';

type Preset = 'today' | 'week' | 'month' | 'custom';

export default function Reports() {
  const today = dateKey();
  const [preset, setPreset] = useState<Preset>('today');
  const [range, setRange] = useState({ from: today, to: today });
  const [report, setReport] = useState<ReportRange | null>(null);
  const [busy, setBusy] = useState(false);
  const { push } = useToast();

  useEffect(() => {
    if (preset === 'today') setRange({ from: today, to: today });
    if (preset === 'week') setRange({ from: addDaysKey(today, -6), to: today });
    if (preset === 'month') setRange({ from: addDaysKey(today, -29), to: today });
  }, [preset, today]);

  const load = useCallback(async () => {
    setReport(await call<ReportRange>('reports.range', { from: range.from, to: range.to }));
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const days = useMemo(() => (report ? report.days : []), [report]);
  const maxDay = Math.max(1, ...days.map((d) => d.visitors));
  const maxHour = Math.max(1, ...(report ? report.hourly.map((h) => h.count) : [1]));

  const downloadCsv = async () => {
    setBusy(true);
    try {
      const res = await call<{ filename: string; content: string; rows: number }>('reports.csv', { from: range.from, to: range.to });
      const saved = await exportCsv(res.filename, res.content);
      if (!saved.ok) push(saved.error || 'فشل التصدير', 'error');
      else if (saved.data && !saved.data.canceled) push(`تم حفظ التقرير: ${saved.data.path}`);
    } catch (err) {
      push((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!report) return <Card><Loading /></Card>;

  const t = report.totals;
  const apptTotal = t.appts;

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12, flexWrap: 'wrap' }}>
          <Segmented<Preset>
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'today', label: 'يوم' },
              { value: 'week', label: '٧ أيام' },
              { value: 'month', label: '٣٠ يوم' },
              { value: 'custom', label: 'مخصص' },
            ]}
          />
          <div className="row" style={{ gap: 6 }}>
            <input
              className="input num"
              type="date"
              value={range.from}
              onChange={(e) => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }}
              style={{ width: 152 }}
              aria-label="من"
            />
            <span className="cell-sub">إلى</span>
            <input
              className="input num"
              type="date"
              value={range.to}
              onChange={(e) => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }}
              style={{ width: 152 }}
              aria-label="إلى"
            />
          </div>
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <button className="btn" onClick={() => void downloadCsv()} disabled={busy} data-testid="report-csv">
              <Icon name="download" size={16} />
              {busy ? 'بيتصدّر…' : 'تصدير CSV'}
            </button>
            <button className="btn" onClick={() => void printPage()} data-testid="report-print">
              <Icon name="print" size={16} />
              طباعة
            </button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="report-head">
          <div className="rail-mark" style={{ width: 40, height: 40, fontSize: 20, borderRadius: 12 }}>ح</div>
          <div style={{ flex: 1 }}>
            <h2>{report.settings.orgName}</h2>
            <div className="report-meta">
              {report.settings.deskLabel} · {report.from === report.to ? longDate(report.from) : `${shortDate(report.from)} — ${shortDate(report.to)}`} · اتصدر {clockNow()}
            </div>
          </div>
          <span className="pill copper">تقرير حركة {report.from === report.to ? 'يوم' : 'فترة'}</span>
        </div>

        <div className="stat-row">
          <div className="stat">
            <b className="num" data-testid="rep-visitors">{t.visitors}</b>
            <span>زائر في الفترة</span>
          </div>
          <div className="stat">
            <b className="num" data-testid="rep-avg">{t.avgMinutes ? humanDuration(t.avgMinutes) : '—'}</b>
            <span>متوسط مدة الزيارة</span>
          </div>
          <div className="stat">
            <b className="num" data-testid="rep-noshow">{t.noShowRate}%</b>
            <span>نسبة عدم الحضور ({t.noShow} من {t.done + t.arrived + t.noShow})</span>
          </div>
          <div className="stat">
            <b className="num"><span dir="ltr">{t.parcelsOut}/{t.parcelsIn}</span></b>
            <span>طرود اتسلّمت / وصلت</span>
          </div>
        </div>
      </Card>

      <div className={days.length > 1 ? 'cols-2 grid' : 'grid'}>
        {days.length > 1 && (
          <Card title="الزوار يوم بيوم" sub={`أعلى يوم ${Math.max(...days.map((d) => d.visitors))} زائر`}>
            <div className="bars" style={{ height: 124 }}>
              {days.map((d) => (
                <div className="bar-col" key={d.day}>
                  <span className="bar-value num">{d.visitors || ''}</span>
                  <div
                    className={`bar ${d.visitors === maxDay && d.visitors > 0 ? 'peak' : ''}`}
                    style={{ height: `${Math.max(3, (d.visitors / maxDay) * 88)}px` }}
                  />
                  <span className="bar-label num">{days.length > 10 ? d.day.slice(8) : shortDate(d.day).split(' ')[0]}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card title="الزوار بالساعة" sub={days.length > 1 ? 'مجموع الفترة كلها' : 'حركة اليوم بالساعة'}>
          <div className="bars" style={{ height: 124 }}>
            {report.hourly.map((h) => (
              <div className="bar-col" key={h.hour}>
                <span className="bar-value num">{h.count || ''}</span>
                <div
                  className={`bar ${h.count === maxHour && h.count > 0 ? 'peak' : ''}`}
                  style={{ height: `${Math.max(3, (h.count / maxHour) * 88)}px` }}
                />
                <span className="bar-label num">{h.hour}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="cols-2 grid">
        <Card title="المواعيد" sub={`${apptTotal} ميعاد في الفترة`}>
          {apptTotal === 0 ? (
            <Empty icon="calendar" title="مفيش مواعيد في الفترة دي" />
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {(['pending', 'arrived', 'done', 'no_show', 'canceled'] as const).map((k) => {
                const v = k === 'pending' ? t.appts - t.arrived - t.done - t.noShow - t.canceled : t[k === 'no_show' ? 'noShow' : k];
                const pctv = apptTotal ? Math.round((Math.max(0, v) / apptTotal) * 100) : 0;
                return (
                  <div className="util-row" key={k} style={{ gridTemplateColumns: '92px 1fr 46px' }}>
                    <span style={{ fontSize: 12 }}>{APPT_STATUS_LABEL[k]}</span>
                    <div className="util-bar"><i style={{ width: `${pctv}%` }} /></div>
                    <span className="util-pct num">{Math.max(0, v)}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="hint-line" style={{ marginTop: 12 }}>
            <Icon name="warning" size={14} />
            نسبة عدم الحضور = المواعيد اللي محصلش حضورها ÷ المواعيد اللي حضرت أو خلصت.
          </div>
        </Card>

        <Card title="استغلال القاعات" sub="من بداية لآخر وقت العمل">
          {report.utilization.map((u) => (
            <div className="util-row" key={u.id}>
              <span style={{ fontSize: 12.5 }}>
                {u.name}
                <span className="cell-sub"> · {u.floor} · {u.capacity} فرد</span>
              </span>
              <div className="util-bar"><i style={{ width: `${u.pct}%` }} /></div>
              <span className="util-pct num">{u.pct}%</span>
            </div>
          ))}
        </Card>
      </div>

      <div className="cols-2 grid">
        <Card title="أكتر المضيفين استقبالًا">
          {report.hosts.length === 0 ? (
            <Empty icon="users" title="مفيش زيارات" />
          ) : (
            report.hosts.map((h) => (
              <div className="staff-row" key={h.name}>
                <div className="avatar copper">{h.name.slice(0, 1)}</div>
                <div className="who"><strong>{h.name}</strong></div>
                <span className="pill ink num">{h.c} زائر</span>
              </div>
            ))
          )}
        </Card>

        <Card title="الأغراض والشيفتات">
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {(['morning', 'evening', 'night', 'off'] as const).map((k) => (
              <span className="pill ink num" key={k}>
                {k === 'morning' ? 'صباحي' : k === 'evening' ? 'مسائي' : k === 'night' ? 'ليلي' : 'راحة'}: {report.shiftCounts[k]}
              </span>
            ))}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {report.purposes.map((p) => (
              <span className="pill copper num" key={p.name}>{p.name} · {p.c}</span>
            ))}
          </div>
        </Card>
      </div>

      {days.length > 1 && (
        <Card title="تفصيل يوم بيوم" flush>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>اليوم</th>
                  <th>زوار</th>
                  <th>خلصوا</th>
                  <th>متوسط المدة</th>
                  <th>مواعيد</th>
                  <th>لم يحضر</th>
                  <th>نسبة الغياب</th>
                  <th>طرود</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.day}>
                    <td className="nowrap">{shortDate(d.day)}</td>
                    <td className="num">{d.visitors}</td>
                    <td className="num">{d.closed}</td>
                    <td className="num">{d.avgMinutes ? humanDuration(d.avgMinutes) : '—'}</td>
                    <td className="num">{d.appts}</td>
                    <td className="num">{d.noShow}</td>
                    <td className="num">{d.noShowRate}%</td>
                    <td className="num">{d.parcelsIn}/{d.parcelsOut}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
