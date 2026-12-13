import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { call, bridgeAvailable } from './lib/api';
import type { AppInfo, Notification } from './lib/types';
import { clockNow, dateKey, longDate, timeOf } from './lib/format';
import Dashboard from './screens/Dashboard';
import Board from './screens/Board';
import Visitors from './screens/Visitors';
import Appointments from './screens/Appointments';
import Rooms from './screens/Rooms';
import Parcels from './screens/Parcels';
import StaffShifts from './screens/StaffShifts';
import Reports from './screens/Reports';
import SettingsScreen from './screens/Settings';

type Route =
  | 'dashboard' | 'board' | 'visitors' | 'appointments' | 'rooms'
  | 'parcels' | 'staff' | 'reports' | 'settings';

const NAV: { key: Route; label: string; icon: IconName; title: string; sub: string }[] = [
  { key: 'dashboard', label: 'لوحة اليوم', icon: 'dashboard', title: 'لوحة اليوم', sub: 'كل اللي بيحصل على الاستقبال دلوقتي' },
  { key: 'board', label: 'الداخلين', icon: 'door', title: 'الداخلين الآن', sub: 'شاشة المبنى — مين جوه وفي أنهي قاعة' },
  { key: 'visitors', label: 'الزوار', icon: 'visitors', title: 'الزوار والشارات', sub: 'تسجيل مسبق، وصول، شارة، وخروج' },
  { key: 'appointments', label: 'المواعيد', icon: 'calendar', title: 'المواعيد', sub: 'يوم وأسبوع لكل مضيف أو قاعة' },
  { key: 'rooms', label: 'القاعات', icon: 'rooms', title: 'القاعات والحجوزات', sub: 'السعة والإشغال ومنع التعارض' },
  { key: 'parcels', label: 'الطرود', icon: 'parcel', title: 'الطرود والتوصيلات', sub: 'استلام وتسليم ومين استلم' },
  { key: 'staff', label: 'الشيفتات', icon: 'shifts', title: 'الموظفين والشيفتات', sub: 'المناوبين، تسليم الشيفت، وسجل اليوم' },
  { key: 'reports', label: 'التقارير', icon: 'report', title: 'التقارير', sub: 'حركة الزوار، المدة، ونسبة عدم الحضور' },
  { key: 'settings', label: 'الإعدادات', icon: 'settings', title: 'الإعدادات', sub: 'بيانات الجهة والنسخ الاحتياطي' },
];

function routeFromHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const found = NAV.find((n) => n.key === raw);
  return found ? found.key : 'dashboard';
}

function NotificationsBell() {
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await call<Notification[]>('notifications.list', { limit: 20 }));
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const unread = items.filter((n) => !n.read_at).length;

  const markRead = async (id: number) => {
    await call('notifications.read', { id });
    await load();
  };
  const markAll = async () => {
    await call('notifications.readAll');
    await load();
  };

  return (
    <div className="bell-wrap" ref={wrap}>
      <button
        className={`btn bell-btn ${unread ? 'has-unread' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label="إشعارات المضيفين"
        data-testid="bell"
      >
        <Icon name="bell" size={18} />
        {unread > 0 && <span className="bell-count num" data-testid="bell-count">{unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" data-testid="bell-panel">
          <header>
            <strong>إشعارات المضيفين</strong>
            {unread > 0 && (
              <button className="btn btn-quiet btn-sm" onClick={() => void markAll()}>
                الكل مقروء
              </button>
            )}
          </header>
          {items.length === 0 ? (
            <div className="bell-empty">مفيش إشعارات لسه</div>
          ) : (
            items.map((n) => (
              <div className={`bell-item ${n.read_at ? 'read' : ''}`} key={n.id}>
                <div className="bell-dot" />
                <div className="bell-txt">
                  <strong>{n.title}</strong>
                  <span>{n.body}</span>
                  <small className="num">
                    {n.staff_name ? `${n.staff_name} · ` : ''}{timeOf(n.created_at)}
                  </small>
                </div>
                {!n.read_at && (
                  <button className="btn btn-quiet btn-sm" onClick={() => void markRead(n.id)} title="تم">
                    <Icon name="check" size={15} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [now, setNow] = useState(new Date());
  const [navTick, setNavTick] = useState(0);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 20000);
    return () => clearInterval(t);
  }, []);

  const loadInfo = useCallback(async () => {
    try {
      setInfo(await call<AppInfo>('app.info'));
    } catch {
      setInfo(null);
    }
  }, []);

  useEffect(() => {
    if (!bridgeAvailable()) return;
    void loadInfo();
  }, [loadInfo, navTick]);

  const go = (key: Route) => {
    window.location.hash = `#/${key}`;
    setRoute(key);
  };

  const newVisitor = () => {
    go('visitors');
    setTimeout(() => window.dispatchEvent(new CustomEvent('hudoor:new-visitor')), 60);
  };

  const active = NAV.find((n) => n.key === route) || NAV[0];

  if (!bridgeAvailable()) {
    return (
      <div className="app">
        <div className="content">
          <div className="card">
            <h2 style={{ marginBottom: 8 }}>حضور</h2>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              الواجهة دي بتشتغل جوه برنامج سطح المكتب. شغّل <code>npm start</code> أو نزّل نسخة الويندوز.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="rail-brand">
          <div className="rail-mark">ح</div>
          <small>HUDOOR</small>
        </div>
        <nav className="rail-nav">
          {NAV.map((n) => (
            <button
              key={n.key}
              className={`rail-item ${route === n.key ? 'active' : ''}`}
              onClick={() => go(n.key)}
              data-testid={`nav-${n.key}`}
              title={n.label}
            >
              <Icon name={n.icon} size={19} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <Icon name="badge" size={16} />
          <span className="num">v{info?.version ?? '2.0.0'}</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-titles">
            <h1>{active.title}</h1>
            <div className="topbar-sub">
              {info ? `${info.settings.orgName} · ${active.sub}` : active.sub}
            </div>
          </div>
          <div className="topbar-right">
            <NotificationsBell />
            <div className="clock-card">
              <Icon name="clock" size={18} />
              <div>
                <div className="clock-time num">{clockNow(now)}</div>
                <div className="clock-date">{longDate(dateKey(now))}</div>
              </div>
            </div>
            <button className="btn btn-primary" onClick={newVisitor} data-testid="topbar-new-visitor">
              <Icon name="plus" size={17} />
              تسجيل زائر
            </button>
          </div>
        </header>

        <div className="content">
          {route === 'dashboard' && <Dashboard onNavigate={go} onChanged={loadInfo} />}
          {route === 'board' && <Board onNavigate={go} />}
          {route === 'visitors' && <Visitors onChanged={loadInfo} />}
          {route === 'appointments' && <Appointments onChanged={loadInfo} />}
          {route === 'rooms' && <Rooms onChanged={loadInfo} />}
          {route === 'parcels' && <Parcels onChanged={loadInfo} />}
          {route === 'staff' && <StaffShifts />}
          {route === 'reports' && <Reports />}
          {route === 'settings' && <SettingsScreen onSaved={() => setNavTick((n) => n + 1)} />}
          <div className="footer-note">حضور · نسخة {info?.version ?? '2.0.0'} · قاعدة بيانات محلية على الجهاز</div>
        </div>
      </main>
    </div>
  );
}
