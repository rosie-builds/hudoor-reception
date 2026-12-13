import type { PreReg, Settings, Visitor } from '../lib/types';
import { Qr } from './Ui';
import { Icon } from './Icon';
import { clockTime, longDate, timeOf } from '../lib/format';

/** The badge the visitor wears — printed from the app, QR included. */
export function VisitorBadge({ visitor, settings }: { visitor: Visitor; settings: Settings }) {
  return (
    <div className="id-card" data-testid="visitor-badge">
      <div className="id-card-top">
        <div className="id-card-org">
          <div className="id-mark">ح</div>
          <div>
            <strong>{settings.orgName}</strong>
            <span>{settings.deskLabel}</span>
          </div>
        </div>
        <span className="id-kind">زائر</span>
      </div>

      <div className="id-card-body">
        <div className="id-badge-no">
          <small>شارة رقم</small>
          <b className="num">{settings.badgePrefix}-{visitor.badge_no}</b>
        </div>
        <div className="id-name">{visitor.name}</div>
        {visitor.company && <div className="id-company">{visitor.company}</div>}
        <div className="id-rows">
          <div>
            <span>الغرض</span>
            <strong>{visitor.purpose}</strong>
          </div>
          <div>
            <span>المضيف</span>
            <strong>{visitor.host_name || '—'}</strong>
          </div>
          <div>
            <span>القاعة</span>
            <strong>{visitor.room_name || '—'}</strong>
          </div>
          <div>
            <span>الدخول</span>
            <strong className="num">{timeOf(visitor.check_in)}</strong>
          </div>
        </div>
      </div>

      <div className="id-card-foot">
        <Qr text={`HUDOOR|V|${visitor.badge_no}|${visitor.id}|${visitor.check_in}`} size={104} />
        <div className="id-foot-txt">
          <div className="id-date num">{longDate(visitor.check_in)}</div>
          <p>{settings.badgeNote}</p>
        </div>
      </div>
    </div>
  );
}

/** The pass the visitor receives before arriving: a code plus a QR to scan. */
export function PreRegCard({ preReg, settings }: { preReg: PreReg; settings: Settings }) {
  return (
    <div className="id-card pre-card" data-testid="prereg-card">
      <div className="id-card-top">
        <div className="id-card-org">
          <div className="id-mark">ح</div>
          <div>
            <strong>{settings.orgName}</strong>
            <span>تصريح دخول مسبق</span>
          </div>
        </div>
        <span className="id-kind">QR</span>
      </div>

      <div className="id-card-body">
        <div className="id-name">{preReg.visitor_name}</div>
        {preReg.company && <div className="id-company">{preReg.company}</div>}
        <div className="id-rows">
          <div>
            <span>يوم الزيارة</span>
            <strong>{longDate(preReg.expected_at)}</strong>
          </div>
          <div>
            <span>الساعة</span>
            <strong className="num">{clockTime(preReg.expected_at)}</strong>
          </div>
          <div>
            <span>المضيف</span>
            <strong>{preReg.host_name || '—'}</strong>
          </div>
          <div>
            <span>القاعة</span>
            <strong>{preReg.room_name || '—'}</strong>
          </div>
          <div>
            <span>الغرض</span>
            <strong>{preReg.purpose}</strong>
          </div>
        </div>
      </div>

      <div className="id-card-foot">
        <Qr text={`HUDOOR|PRE|${preReg.code}`} size={116} />
        <div className="id-foot-txt">
          <div className="pre-code num" data-testid="prereg-code">{preReg.code}</div>
          <p>
            <Icon name="qr" size={13} /> اعرض الكود أو الـ QR في الاستقبال، والموظف هيسجّل وصولك على طول.
          </p>
        </div>
      </div>
    </div>
  );
}
