import { Placeholder } from '../../../../components/placeholder';
import { getT } from '../../../../lib/i18n';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { t } = await getT(params);
  return <Placeholder title={t('dashboard.professionalTitle')} body={t('dashboard.comingSoon')} />;
}
