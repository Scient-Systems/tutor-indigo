
// Whether this site shows memberships and payments, asked of sqa_django_app once
// per page (GET /sqa/api/features/). It follows the sqa_django_app.payments_off
// waffle switch, so Django admin turns the Membership link, dashboard panel,
// plan redirect and plans button on or off with no rebuild or config change.
// INDIGO_SHOW_MEMBERSHIP false (a site that never sells plans) still hides them.
// If the endpoint can't answer, payments count as on: the behaviour before it.
// NOTE: rendered by Jinja before webpack. Never write two opening braces in a row.

let sqaFeaturesRequest = null;

const sqaFeatures = () => {
  if (!sqaFeaturesRequest) {
    sqaFeaturesRequest = fetch(`${getConfig().LMS_BASE_URL}/sqa/api/features/`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : { payments: true }))
      .catch(() => ({ payments: true }));
  }
  return sqaFeaturesRequest;
};

// true or false once known, null while asking. Callers show nothing for null,
// so a site with payments off never flashes a Membership link.
const useSqaPaymentsOn = () => {
  const neverSells = getConfig().INDIGO_SHOW_MEMBERSHIP === false;
  const [on, setOn] = useState(neverSells ? false : null);
  useEffect(() => {
    if (neverSells) { return undefined; }
    let alive = true;
    sqaFeatures().then((f) => { if (alive) { setOn(f.payments !== false); } });
    return () => { alive = false; };
  }, []);
  return on;
};

// ---- single-course purchases (sqa_django_app task-purchase-02/02b) ------------

// "49.00", "usd" -> "$49.00" in the visitor's locale. Never a hard-coded price.
const sqaFormatPrice = (amount, currency) => {
  const code = (currency || 'usd').toUpperCase();
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(Number(amount));
  } catch (e) {
    return `${amount} ${code}`;
  }
};

// Prices of the given courses for this visitor: one request per 50 courses
// (GET /sqa/api/purchase/prices/), merged. Only courses they can buy appear.
// Nothing while payments are off or until the answer is in.
const useSqaCoursePrices = (courseIds) => {
  const payments = useSqaPaymentsOn();
  const [prices, setPrices] = useState({});
  const ids = Array.from(new Set(courseIds.filter(Boolean)));
  const key = ids.join('|');
  useEffect(() => {
    if (payments !== true || !ids.length) { setPrices({}); return undefined; }
    let alive = true;
    const chunks = [];
    for (let i = 0; i < ids.length; i += 50) { chunks.push(ids.slice(i, i + 50)); }
    Promise.all(chunks.map((chunk) => {
      const qs = chunk.map((id) => `course_id=${encodeURIComponent(id)}`).join('&');
      return fetch(`${getConfig().LMS_BASE_URL}/sqa/api/purchase/prices/?${qs}`, { credentials: 'include' })
        .then((res) => (res.ok ? res.json() : {}))
        .catch(() => ({}));
    })).then((parts) => {
      if (alive) { setPrices(Object.assign({}, ...parts)); }
    });
    return () => { alive = false; };
  }, [payments, key]);
  return prices;
};
