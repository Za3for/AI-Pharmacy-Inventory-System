import { useEffect, useState } from 'react';
import { getSalesAnalytics } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, PageHeader } from '../components/ui';
import AnalyticsBento from '../components/ui/AnalyticsBento';

export default function Sales() {
  const { lang, t } = usePreferences();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getSalesAnalytics()
      .then(setAnalytics)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <PageHeader title={t('salesAnalytics')} />

      <AsyncState loading={loading} error={error}>
        {analytics && <AnalyticsBento analytics={analytics} lang={lang} />}
      </AsyncState>
    </div>
  );
}
