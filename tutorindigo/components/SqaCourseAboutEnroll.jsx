
// Catalog course about page: the enroll button, plus the course's membership
// requirement.
//
// The stock button shows "An error occurred. Please try again later." for any
// failed enrollment, even when the LMS says why (sqa_django_app answers 400
// "User has no active membership"). This one shows the requirement before the
// click, and says plainly why a learner can't enroll, with a link to the plans.
//
// Eligibility comes from sqa_django_app (/sqa/api/course/<id>/check/<user>/), the
// same check the enrollment gate runs. The requirement and the learner's plan
// are only used to word the message. The APIs need a login, so anonymous
// visitors see the stock button, which sends them to sign in.
// NOTE: rendered by Jinja before webpack. Never write two opening braces in a row.

const SQA_ACCOUNT_TYPE_LABELS = {
  student: 'student',
  'teacher-pd': 'teacher PD',
  professional: 'professional',
  'scient-staff': 'Scient staff',
};

const sqaAboutCourseId = () => {
  const m = window.location.pathname.match(/\/courses\/([^/]+)\/about/);
  return m ? decodeURIComponent(m[1]) : null;
};

const sqaTagLabel = (tag) => SQA_ACCOUNT_TYPE_LABELS[tag] || tag.replace(/-/g, ' ');

// Why this learner can't enroll, in words. null when nothing in the requirement
// explains it (then the server's own reason is shown).
const sqaBlockedReason = (req, membership) => {
  if (!req) { return null; }
  const level = req.required_level ? req.required_level_display : null;
  if (!membership) {
    return level
      ? `This course needs the ${level} plan. You don't have a membership yet.`
      : 'This course needs a membership.';
  }
  if (level && req.required_rank != null && membership.rank < req.required_rank) {
    return `This course needs the ${level} plan. You're on ${membership.level_display}.`;
  }
  const have = (membership.tags || []).concat([membership.account_type]);
  const missing = (req.required_tags || []).filter((t) => have.indexOf(t) === -1);
  if (missing.length) {
    return `This course is only for ${missing.map(sqaTagLabel).join(', ')} accounts.`;
  }
  return null;
};

// A level can be bought; a missing tag or account type can't.
const sqaCanUpgrade = (req, membership) => {
  if (!req || !req.required_level) { return false; }
  return !membership || req.required_rank == null || membership.rank < req.required_rank;
};

const SqaEnrollIcon = ({ kind }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === 'lock' && <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>}
    {kind === 'tag' && <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>}
    {kind === 'check' && <path d="M20 6 9 17l-5-5" />}
    {kind === 'alert' && <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.01" /></>}
  </svg>
);

// What this course needs, as a small chip above the Enroll button.
const SqaCourseRequirement = ({ req, owned }) => {
  if (owned) {
    return <span className="sqa-enroll-chip"><SqaEnrollIcon kind="check" />You own this course</span>;
  }
  if (!req) { return null; }
  const parts = [];
  if (req.required_level) { parts.push(`${req.required_level_display} plan`); }
  if ((req.required_tags || []).length) {
    parts.push(`${req.required_tags.map(sqaTagLabel).join(', ')} accounts`);
  }
  if (!parts.length) { return null; }
  return <span className="sqa-enroll-chip"><SqaEnrollIcon kind="lock" />{parts.join(' · ')}</span>;
};

// Title and one sentence for a learner who can't enroll yet.
const sqaEnrollNotice = (req, membership, opts) => {
  const { buyOnly, canBuy, canUpgrade } = opts;
  if (buyOnly) {
    return {
      icon: 'tag',
      title: 'Sold individually',
      text: canBuy
        ? 'No membership includes this course. Buy it once and keep it.'
        : 'No membership includes this course, and it isn\'t on sale right now.',
    };
  }
  const level = req && req.required_level ? req.required_level_display : null;
  const lowRank = !membership || (req && req.required_rank != null && membership.rank < req.required_rank);
  if (level && lowRank) {
    const now = membership ? `You're on ${membership.level_display}.` : 'You don\'t have a membership yet.';
    let next = '';
    if (canUpgrade && canBuy) { next = ' Upgrade your plan, or buy just this course.'; }
    else if (canUpgrade) { next = ' Upgrade your plan to enroll.'; }
    else if (canBuy) { next = ' You can buy just this course.'; }
    return { icon: 'lock', title: `${level} plan course`, text: now + next };
  }
  const reason = sqaBlockedReason(req, membership);
  return {
    icon: 'lock',
    title: reason ? 'Not open to your account' : 'You can\'t enroll yet',
    text: (reason || '') + (canBuy ? `${reason ? ' ' : ''}You can buy just this course.` : ''),
  };
};

const SqaEnrollNotice = ({ notice, error }) => (
  <div role="status" className={`sqa-enroll-notice${error ? ' sqa-enroll-notice-error' : ''}`}>
    <span className="sqa-enroll-notice-icon"><SqaEnrollIcon kind={notice.icon} /></span>
    <div>
      <p className="sqa-enroll-notice-title">{notice.title}</p>
      {notice.text && <p className="sqa-enroll-notice-text">{notice.text}</p>}
    </div>
  </div>
);

const SqaCourseAboutEnroll = ({ ecommerceCheckout, onEcommerceCheckout, onEnroll, isEnrollmentPending }) => {
  const user = getAuthenticatedUser();
  const courseId = sqaAboutCourseId();
  const [req, setReq] = useState(null);
  const [membership, setMembership] = useState(null);
  const [eligible, setEligible] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const [purchase, setPurchase] = useState(null);
  const payments = useSqaPaymentsOn();

  useEffect(() => {
    if (!user || !courseId) { return undefined; }
    let alive = true;
    const http = getAuthenticatedHttpClient();
    const base = `${getConfig().LMS_BASE_URL}/sqa/api`;
    const course = encodeURIComponent(courseId);
    const name = encodeURIComponent(user.username);
    http.get(`${base}/course/${course}/requirement/`)
      .then(({ data }) => { if (alive) { setReq(data); } })
      .catch(() => {});
    http.get(`${base}/user/${name}/`)
      .then(({ data }) => { if (alive) { setMembership(data); } })
      .catch(() => {});
    http.get(`${base}/course/${course}/check/${name}/`)
      .then(({ data }) => { if (alive) { setEligible(!!data.eligible); } })
      .catch(() => {});
    // Can this learner buy just this course? (task-purchase-02)
    http.get(`${base}/course/${course}/purchase/`)
      .then(({ data }) => { if (alive) { setPurchase(data); } })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const lms = getConfig().LMS_BASE_URL;
  // No plans link while payments are off (SqaFeatures.jsx).
  const plans = payments !== true
    ? null
    : <a className="btn btn-outline-primary" href="/sqa-payment">See membership plans</a>;

  // "Buy this course – $49": only when for sale to this learner, not owned, payments on.
  const buy = (payments === true && purchase && purchase.for_sale && !purchase.owned)
    ? (
      <a className="btn btn-primary" href={`/sqa-payment/checkout?course_id=${encodeURIComponent(courseId)}`}>
        Buy this course – {sqaFormatPrice(purchase.amount, purchase.currency)}
      </a>
    )
    : null;

  // Paid seats, and anonymous visitors: the stock flow already does the right thing.
  if (ecommerceCheckout || !user || !courseId) {
    return (
      <button type="button" className="btn btn-primary" disabled={isEnrollmentPending}
        onClick={ecommerceCheckout ? onEcommerceCheckout : onEnroll}>
        {isEnrollmentPending ? 'Enrolling...' : 'Enroll now'}
      </button>
    );
  }

  const enroll = () => {
    setPending(true);
    setError(null);
    const form = new URLSearchParams();
    form.append('course_id', courseId);
    form.append('enrollment_action', 'enroll');
    getAuthenticatedHttpClient().post(`${lms}/change_enrollment`, form.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    })
      .then(({ data }) => { window.location.href = data || `${lms}/dashboard`; })
      .catch((err) => {
        const attrs = (err && err.customAttributes) || {};
        const status = attrs.httpErrorStatus || (err && err.response && err.response.status);
        if (status === 403) {
          const next = `/courses/${courseId}/about`;
          window.location.href = `${getConfig().LOGIN_URL}?next=${encodeURIComponent(next)}`;
          return;
        }
        const body = attrs.httpErrorResponseData || (err && err.response && err.response.data);
        setError(sqaBlockedReason(req, membership)
          || (status === 400 && typeof body === 'string' && body)
          || 'Something went wrong. Please try again.');
        setPending(false);
      });
  };

  const blocked = eligible === false;
  // Price and no required level: sold individually, no membership includes it
  // (sqa_django_app task-purchase-08). The plans button stays hidden (sqaCanUpgrade).
  const buyOnly = blocked && !!req && !req.required_level && !(req.required_tags || []).length;
  const canUpgrade = !!plans && sqaCanUpgrade(req, membership);
  let notice = null;
  if (error) {
    notice = { icon: 'alert', title: 'Couldn\'t enroll', text: error };
  } else if (blocked) {
    notice = sqaEnrollNotice(req, membership, { buyOnly, canBuy: !!buy, canUpgrade });
  }
  const owned = !!(purchase && purchase.owned);

  return (
    <div className="sqa-enroll">
      {!blocked && <SqaCourseRequirement req={req} owned={owned} />}
      {notice && <SqaEnrollNotice notice={notice} error={!!error} />}
      <div className="sqa-enroll-actions">
        {blocked
          ? <>{buy}{canUpgrade && plans}</>
          : (
            <button type="button" className="btn btn-primary" disabled={pending} onClick={enroll}>
              {pending ? 'Enrolling...' : 'Enroll now'}
            </button>
          )}
        {error && !blocked && canUpgrade && plans}
      </div>
    </div>
  );
};
