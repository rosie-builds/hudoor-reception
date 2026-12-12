import { useCallback, useEffect, useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { call, bridgeAvailable } from './lib/api';
import type { AppInfo } from './lib/types';
import { clockNow, dateKey, longDate } from './lib/format';
import Dashboard from './screens/Dashboard';
import Visitors from './screens/Visitors';
import Appointments from './screens/Appointments';
import Rooms from './screens/Rooms';
import StaffShifts from './screens/StaffShifts';
import Reports from './screens/Reports';
import SettingsScreen from './screens/Settings';

type Route = 'dashboard' | 'visitors' | 'appointments' | 'rooms' | 'staff' | 'reports' | 'settings';

const NAV: { key: Route; label: string; icon: IconName; title: string; sub: string }[] = [
  { key: 'dashboard', label: 'لوحة اليوم', icon: 'dashboard', title: 'لوحة اليوم', sub: 'نظرة سريعة على حركة الاستقبال دلوقتي' },
  { key: 'visitors', label: 'الزوار', icon: 'visitors', title: 'الزوار', sub: 'تسجيل الدخول والخروج وشارات الزيارة' },
  { key: 'appointments', label: 'المواعيد', icon: 'calendar', title: 'المواعيد', sub: 'مواعيد اليوم وتسجيل الحضور' },
  { key: 'rooms', label: 'القاعات', icon: 'rooms', title: 'القاعات والغرف', sub: 'الحجوزات وحالة كل قاعة' },
  { key: 'staff', label: 'الشيفتات', icon: 'shifts', title: 'الموظفين والشيفتات', sub: 'جدول الأسبوع والمناوبين الآن' },
  { key: 'reports', label: 'التقارير', icon: 'report', title: 'تقرير اليوم', sub: 'أرقام الحركة والقاعات والمناوبين' },
  { key: 'settings', label: 'الإعدادات', icon: 'settings', title: 'الإعدادات', sub: 'بيانات الجهة والنسخ الاحتياطي' },
];

function routeFromHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const found = NAV.find((n) => n.key === raw);
  return found ? found.key : 'dashboard';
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
              <Icon name={n.icon} size={20} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <Icon name="badge" size={16} />
          <span className="num">v{info?.version ?? '1.0.0'}</span>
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
          {route === 'visitors' && <Visitors onChanged={loadInfo} />}
          {route === 'appointments' && <Appointments onChanged={loadInfo} />}
          {route === 'rooms' && <Rooms />}
          {route === 'staff' && <StaffShifts />}
          {route === 'reports' && <Reports />}
          {route === 'settings' && <SettingsScreen onSaved={() => setNavTick((n) => n + 1)} />}
          <div className="footer-note">حضور · نسخة {info?.version ?? '1.0.0'} · قاعدة بيانات محلية على الجهاز</div>
        </div>
      </main>
    </div>
  );
}
