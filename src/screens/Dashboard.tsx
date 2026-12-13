import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { DashboardSummary, Visitor } from '../lib/types';
import { Card, Empty, Loading, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import {
  APPT_STATUS_LABEL, APPT_STATUS_TONE, SHIFT_LABEL, clockTime, dateKey, humanDuration,
  minutesSince, relativeDay, timeOf,
} from '../lib/format';

type Route = 'dashboard' | 'board' | 'visitors' | 'appointments' | 'rooms' | 'parcels' | 'staff' | 'reports' | 'settings';

export default function Dashboard({
  onNavigate,
  onChanged,
}: {
  onNavigate: (r: Route) => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState('');
  const { push } = useToast();

  const load = useCallback(async () => {
    try {
      setData(await call<DashboardSummary>('dashboard.summary', { date: dateKey() }));
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 45000);
    return () => clearInterval(t);
  }, [load]);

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

  if (error) return <Card title="مشكلة في التحميل"><div className="form-error">{error}</div></Card>;
  if (!data) return <Card><Loading /></Card>;

  const { kpi } = data;
  const maxHour = Math.max(1, ...data.hourly.map((h) => h.count));
  const peak = data.hourly.reduce((a, b) => (b.count > a.count ? b : a), data.hourly[0] || { hour: 0, count: 0 });

  return (
    <div className="stack">
      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-label"><Icon name="visitors" size={14} /> زوار اليوم</div>
          <div className="kpi-value num" data-testid="kpi-visitors">{kpi.visitorsToday}</div>
          <div className="kpi-foot">
            <span className="pulse" /> <span data-testid="kpi-inside">{kpi.insideNow}</span> داخل المبنى الآن
          </div>
        </div>

        <div className="kpi tone-sky">
          <div className="kpi-label"><Icon name="calendar" size={14} /> مواعيد اليوم</div>
          <div className="kpi-value num">
            {kpi.apptsTotal}
            <small> · {kpi.apptsPending} منتظر</small>
          </div>
          <div className="kpi-foot">
            {kpi.apptsDone} خلص · {kpi.apptsArrived} حاضر
            {kpi.lateArrivals > 0 ? ` · ${kpi.lateArrivals} متأخر` : ''}
          </div>
        </div>

        <div className="kpi tone-plum">
          <div className="kpi-label"><Icon name="qr" size={14} /> متوقع وصولهم</div>
          <div className="kpi-value num" data-testid="kpi-expected">{kpi.expectedToday}</div>
          <div className="kpi-foot">تسجيل مسبق بكود و QR</div>
        </div>

        <div className="kpi tone-sage">
          <div className="kpi-label"><Icon name="parcel" size={14} /> طرود في الأمانة</div>
          <div className="kpi-value num" data-testid="kpi-parcels">{kpi.parcelsWaiting}</div>
          <div className="kpi-foot">{kpi.staffOnShift} مناوبين · شيفت {SHIFT_LABEL[kpi.shiftKind]}</div>
        </div>
      </div>

      <div className="dash-grid">
        <div className="stack">
          <Card
            title="الآن في الاستقبال"
            sub={`${kpi.insideNow} زائر لسه جوه من ${kpi.capacity} فرد سعة المبنى`}
            action={
              <button className="btn btn-sm" onClick={() => onNavigate('board')}>
                شاشة الداخلين
                <Icon name="arrowLeft" size={15} />
              </button>
            }
          >
            {data.activeVisitors.length === 0 ? (
              <Empty icon="visitors" title="مفيش زوار جوه المبنى" hint="أول ما حد يسجّل دخول هيظهر هنا" />
            ) : (
              <div className="live-list">
                {data.activeVisitors.map((v) => (
                  <div className="live-row" key={v.id}>
                    <div className="avatar copper">{v.name.slice(0, 1)}</div>
                    <div className="who">
                      <strong>{v.name}</strong>
                      <span>
                        {v.host_name ? `مع ${v.host_name}` : 'بدون مضيف'}
                        {v.room_name ? ` · ${v.room_name}` : ''}
                      </span>
                    </div>
                    <span className="pill ink num">شارة {v.badge_no}</span>
                    <span className="live-time num">{humanDuration(minutesSince(v.check_in))}</span>
                    <button className="btn btn-sm" onClick={() => void checkOut(v)}>خروج</button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {data.lateAppointments.length > 0 && (
            <Card
              title="وصول متأخر"
              sub="مواعيد فات وقتها ومحدش سجّل حضور"
              action={<span className="pill rose num">{data.lateAppointments.length}</span>}
            >
              <div className="timeline">
                {data.lateAppointments.map((a) => (
                  <div className="tl-row" key={a.id} data-testid={`late-${a.id}`}>
                    <div className="tl-time num">{timeOf(a.starts_at)}</div>
                    <div className="tl-body">
                      <strong>{a.title}</strong>
                      <span>{a.visitor_name}{a.host_name ? ` · ${a.host_name}` : ''}</span>
                    </div>
                    <button className="btn btn-sm" onClick={() => onNavigate('appointments')}>المواعيد</button>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card
            title="المواعيد القادمة"
            action={<button className="btn btn-quiet btn-sm" onClick={() => onNavigate('appointments')}>الكل</button>}
          >
            {data.nextAppointments.length === 0 ? (
              <Empty icon="calendar" title="مفيش مواعيد جاية النهاردة" />
            ) : (
              <div className="timeline">
                {data.nextAppointments.map((a) => (
                  <div className="tl-row" key={a.id}>
                    <div className="tl-time num">{clockTime(a.starts_at)}</div>
                    <div className="tl-body">
                      <strong>{a.title}</strong>
                      <span>
                        {a.visitor_name}
                        {a.host_name ? ` · ${a.host_name}` : ''}
                        {a.room_name ? ` · ${a.room_name}` : ''}
                      </span>
                    </div>
                    <span className={`pill ${APPT_STATUS_TONE[a.status]}`}>{APPT_STATUS_LABEL[a.status]}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="حركة الزوار بالساعة" sub={peak.count ? `أعلى حركة ${peak.hour}:00 — ${peak.count} زائر` : 'لسه مفيش حركة النهاردة'}>
            <div className="bars">
              {data.hourly.map((h) => (
                <div className="bar-col" key={h.hour}>
                  <span className="bar-value num">{h.count || ''}</span>
                  <div
                    className={`bar ${h.count === maxHour && h.count > 0 ? 'peak' : ''}`}
                    style={{ height: `${Math.max(3, (h.count / maxHour) * 62)}px` }}
                  />
                  <span className="bar-label num">{h.hour}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="stack">
          {data.alerts.length > 0 && (
            <Card title="محتاج انتباه">
              <div className="alerts">
                {data.alerts.map((a) => (
                  <div className={`alert-row ${a.kind === 'late' ? 'rose' : ''}`} key={a.kind}>
                    <Icon name="bell" size={15} />
                    {a.text}
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card
            title="متوقع وصولهم"
            sub="تسجيلات مسبقة بكود — الوصول بيتسجل بالكود"
            action={<button className="btn btn-quiet btn-sm" onClick={() => onNavigate('visitors')}>الزوار</button>}
          >
            {data.preRegs.length === 0 ? (
              <Empty icon="qr" title="مفيش زوار متوقعين النهاردة" />
            ) : (
              <div className="prereg-list compact">
                {data.preRegs.map((p) => (
                  <div className="prereg-row" key={p.id}>
                    <div className="pre-code-chip num">{p.code}</div>
                    <div className="who">
                      <strong>{p.visitor_name}</strong>
                      <span>{clockTime(p.expected_at)}{p.host_name ? ` · ${p.host_name}` : ''}</span>
                    </div>
                    <span className="pill sky">{relativeDay(p.expected_at.slice(0, 10))}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="طرود مستنية"
            action={<button className="btn btn-quiet btn-sm" onClick={() => onNavigate('parcels')}>الطرود</button>}
          >
            {data.parcels.length === 0 ? (
              <Empty icon="parcel" title="مفيش طرود في الأمانة" />
            ) : (
              <div className="timeline">
                {data.parcels.map((p) => (
                  <div className="tl-row" key={p.id}>
                    <div className="tl-time num">{p.ref}</div>
                    <div className="tl-body">
                      <strong>{p.description || 'طرد'}</strong>
                      <span>{p.recipient_staff_name || p.recipient_name} · {p.courier || 'شحن'}</span>
                    </div>
                    <span className="pill amber num">{humanDuration(minutesSince(p.received_at))}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="حالة القاعات" sub={`${data.rooms.length} قاعة`} action={
            <button className="btn btn-quiet btn-sm" onClick={() => onNavigate('rooms')}>الحجوزات</button>
          }>
            <div className="room-strip">
              {data.rooms.slice(0, 6).map((r) => {
                const state = r.status === 'maintenance' ? 'is-maint' : r.current_booking || (r.occupancy ?? 0) > 0 ? 'is-busy' : 'is-free';
                const label =
                  r.status === 'maintenance'
                    ? 'صيانة'
                    : r.current_booking
                      ? `${r.current_booking.title.slice(0, 16)}`
                      : (r.occupancy ?? 0) > 0
                        ? `${r.occupancy} زائر`
                        : 'متاحة';
                return (
                  <div className={`room-chip ${state}`} key={r.id}>
                    <div className="rc-name">{r.name}</div>
                    <div className="rc-meta num">{label}</div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
