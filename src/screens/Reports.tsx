import { useCallback, useEffect, useState } from 'react';
import { call, printPage } from '../lib/api';
import type { DailyReport } from '../lib/types';
import { Card, Empty, Loading } from '../components/Ui';
import { Icon } from '../components/Icon';
import { APPT_STATUS_LABEL, SHIFT_LABEL, clockNow, dateKey, humanDuration, longDate } from '../lib/format';

export default function Reports() {
  const [day, setDay] = useState(dateKey());
  const [report, setReport] = useState<DailyReport | null>(null);

  const load = useCallback(async () => {
    setReport(await call<DailyReport>('reports.daily', { date: day }));
  }, [day]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!report) return <Card><Loading /></Card>;

  const maxHour = Math.max(1, ...report.hourly.map((h) => h.count));
  const totalAppts = Object.values(report.appointments).reduce((a, b) => a + b, 0);

  return (
    <div className="stack">
      <Card flush>
        <div className="row" style={{ padding: '14px 18px', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 16.5 }}>تقرير يوم</h2>
            <div className="card-sub num">{longDate(day)}</div>
          </div>
          <div className="row" style={{ marginInlineStart: 'auto', gap: 8 }}>
            <input className="input num" type="date" value={day} onChange={(e) => setDay(e.target.value || dateKey())} style={{ width: 165 }} />
            <button className="btn" onClick={() => void printPage()} data-testid="report-print">
              <Icon name="print" size={16} />
              طباعة
            </button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="report-head">
          <div className="rail-mark" style={{ width: 40, height: 40, fontSize: 20, borderRadius: 12 }}>
            ح
          </div>
          <div style={{ flex: 1 }}>
            <h2>{report.settings.orgName}</h2>
            <div className="report-meta">
              {report.settings.deskLabel} · تقرير {longDate(report.date)} · اتصدر {clockNow()}
            </div>
          </div>
          <span className="pill copper">تقرير حركة يوم</span>
        </div>

        <div className="stat-row">
          <div className="stat">
            <b className="num">{report.visitorsTotal}</b>
            <span>زائر اليوم</span>
          </div>
          <div className="stat">
            <b className="num">{report.closed}</b>
            <span>خلّصوا زيارة</span>
          </div>
          <div className="stat">
            <b className="num">{report.avgMinutes ? humanDuration(report.avgMinutes) : '—'}</b>
            <span>متوسط مدة الزيارة</span>
          </div>
          <div className="stat">
            <b className="num">{report.insideNow}</b>
            <span>لسه جوه المبنى</span>
          </div>
        </div>
      </Card>

      <div className="cols-2 grid">
        <Card title="حركة الزوار بالساعة">
          <div className="bars" style={{ height: 116 }}>
            {report.hourly.map((h) => (
              <div className="bar-col" key={h.hour}>
                <span className="bar-value num">{h.count || ''}</span>
                <div
                  className={`bar ${h.count === maxHour && h.count > 0 ? 'peak' : ''}`}
                  style={{ height: `${Math.max(3, (h.count / maxHour) * 84)}px` }}
                />
                <span className="bar-label num">{h.hour}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="المواعيد" sub={`${totalAppts} ميعاد`}>
          {totalAppts === 0 ? (
            <Empty icon="calendar" title="مفيش مواعيد في اليوم ده" />
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {(Object.keys(report.appointments) as (keyof typeof report.appointments)[]).map((k) => {
                const v = report.appointments[k];
                const pctv = totalAppts ? Math.round((v / totalAppts) * 100) : 0;
                return (
                  <div className="util-row" key={k} style={{ gridTemplateColumns: '92px 1fr 46px' }}>
                    <span style={{ fontSize: 12 }}>{APPT_STATUS_LABEL[k]}</span>
                    <div className="util-bar">
                      <i style={{ width: `${pctv}%` }} />
                    </div>
                    <span className="util-pct num">{v}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <div className="cols-2 grid">
        <Card title="استغلال القاعات" sub="من بداية لآخر وقت العمل">
          {report.utilization.map((u) => (
            <div className="util-row" key={u.id}>
              <span style={{ fontSize: 12.5 }}>
                {u.name}
                <span className="cell-sub"> · {u.floor}</span>
              </span>
              <div className="util-bar">
                <i style={{ width: `${u.pct}%` }} />
              </div>
              <span className="util-pct num">{u.pct}%</span>
            </div>
          ))}
        </Card>

        <div className="stack">
          <Card title="أكتر المضيفين استقبالًا">
            {report.hosts.length === 0 ? (
              <Empty icon="users" title="مفيش زيارات" />
            ) : (
              report.hosts.map((h) => (
                <div className="staff-row" key={h.name}>
                  <div className="avatar copper">{h.name.slice(0, 1)}</div>
                  <div className="who">
                    <strong>{h.name}</strong>
                  </div>
                  <span className="pill ink num">{h.c} زائر</span>
                </div>
              ))
            )}
          </Card>

          <Card title="الشيفتات والأغراض">
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {(['morning', 'evening', 'night', 'off'] as const).map((k) => (
                <span className="pill ink num" key={k}>
                  {SHIFT_LABEL[k]}: {report.shiftCounts[k]}
                </span>
              ))}
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {report.purposes.map((p) => (
                <span className="pill copper num" key={p.name}>
                  {p.name} · {p.c}
                </span>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
