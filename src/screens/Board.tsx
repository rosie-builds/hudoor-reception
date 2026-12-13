import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api';
import type { BoardData, Visitor } from '../lib/types';
import { Empty, Loading, useToast } from '../components/Ui';
import { Icon } from '../components/Icon';
import { clockNow, humanDuration, minutesSince, timeOf } from '../lib/format';

type Route = 'dashboard' | 'board' | 'visitors' | 'appointments' | 'rooms' | 'parcels' | 'staff' | 'reports' | 'settings';

/** The wall board: who is in the building right now, and which room is busy. */
export default function Board({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const [data, setData] = useState<BoardData | null>(null);
  const [now, setNow] = useState(new Date());
  const [error, setError] = useState('');
  const { push } = useToast();

  const load = useCallback(async () => {
    try {
      setData(await call<BoardData>('board.live'));
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30000);
    const c = setInterval(() => setNow(new Date()), 15000);
    return () => {
      clearInterval(t);
      clearInterval(c);
    };
  }, [load]);

  const checkOut = async (v: Visitor) => {
    try {
      await call('visitors.checkOut', { id: v.id });
      push(`تم تسجيل خروج ${v.name}`);
      await load();
    } catch (err) {
      push((err as Error).message, 'error');
    }
  };

  if (error) return <div className="card"><div className="form-error">{error}</div></div>;
  if (!data) return <Loading />;

  const fill = Math.min(100, Math.round((data.totals.inside / Math.max(1, data.totals.capacity)) * 100));

  return (
    <div className="board">
      <header className="board-head">
        <div className="board-brand">
          <div className="rail-mark">ح</div>
          <div>
            <h2>{data.settings.orgName}</h2>
            <span>{data.settings.deskLabel} · شاشة الداخلين</span>
          </div>
        </div>

        <div className="board-clock">
          <div className="board-time num">{clockNow(now)}</div>
          <div className="board-date">بيتحدث تلقائيًا كل ٣٠ ثانية</div>
        </div>

        <div className="board-totals">
          <div className="board-stat">
            <b className="num" data-testid="board-inside">{data.totals.inside}</b>
            <span>جوه المبنى دلوقتي</span>
          </div>
          <div className="board-stat">
            <b className="num">{data.totals.visitorsToday}</b>
            <span>زوار النهاردة</span>
          </div>
          <div className="board-stat">
            <b className="num">{data.totals.expectedToday}</b>
            <span>متوقع وصولهم</span>
          </div>
          <div className="board-stat">
            <b className="num"><span dir="ltr">{data.totals.roomsBusy}/{data.rooms.length}</span></b>
            <span>قاعات مشغولة</span>
          </div>
        </div>
      </header>

      <div className="board-body">
        <section className="board-people">
          <div className="board-section-head">
            <h3>
              <span className="pulse" /> مين جوه المبنى الآن
            </h3>
            <div className="board-capacity num">
              إشغال {data.totals.inside} من {data.totals.capacity} · {fill}%
            </div>
          </div>

          {data.inside.length === 0 ? (
            <Empty icon="door" title="المبنى فاضي دلوقتي" hint="أول ما حد يسجّل دخول هيظهر هنا على طول" />
          ) : (
            <div className="board-grid">
              {data.inside.map((v) => (
                <div className="board-card" key={v.id} data-testid={`board-card-${v.id}`}>
                  <div className="bc-top">
                    <span className="bc-badge num">{data.settings.badgePrefix}-{v.badge_no}</span>
                    <span className="bc-time num">{humanDuration(minutesSince(v.check_in))}</span>
                  </div>
                  <div className="bc-name">{v.name}</div>
                  <div className="bc-company">{v.company || '—'}</div>
                  <div className="bc-rows">
                    <div>
                      <span>المضيف</span>
                      <strong>{v.host_name || '—'}</strong>
                    </div>
                    <div>
                      <span>القاعة</span>
                      <strong>{v.room_name || '—'}</strong>
                    </div>
                    <div>
                      <span>دخل</span>
                      <strong className="num">{timeOf(v.check_in)}</strong>
                    </div>
                  </div>
                  <button className="btn btn-sm bc-btn" onClick={() => void checkOut(v)} data-testid={`board-out-${v.id}`}>
                    تسجيل خروج
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="board-rooms">
          <div className="board-section-head">
            <h3>حالة القاعات</h3>
            <button className="btn btn-quiet btn-sm" onClick={() => onNavigate('rooms')}>
              الحجوزات
              <Icon name="arrowLeft" size={14} />
            </button>
          </div>
          {data.rooms.map((r) => {
            const busy = !!r.current_booking;
            const occ = r.occupancy || 0;
            return (
              <div className={`board-room ${r.status === 'maintenance' ? 'maint' : busy || occ ? 'busy' : 'free'}`} key={r.id}>
                <div className="br-head">
                  <strong>{r.name}</strong>
                  <span className="num">{occ}/{r.capacity}</span>
                </div>
                <div className="br-sub">
                  {r.status === 'maintenance'
                    ? 'تحت الصيانة'
                    : r.current_booking
                      ? `${r.current_booking.title} · لـ ${timeOf(r.current_booking.ends_at)}`
                      : occ
                        ? 'فيها زوار من غير حجز'
                        : 'متاحة'}
                </div>
                <div className="br-bar">
                  <i style={{ width: `${Math.min(100, Math.round((occ / Math.max(1, r.capacity)) * 100))}%` }} />
                </div>
              </div>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
