import { Card } from '@sarfaesi/ui';
import { Shell } from '../components/shell';

const TILES = [
  { label: 'Pending verification', value: '—', note: 'Phase 2: asset review queue' },
  { label: 'New auction records (24h)', value: '—', note: 'Phase 3: ingestion' },
  { label: 'Stale listings', value: '—', note: 'Phase 3: change monitoring' },
  { label: 'Active subscriptions', value: '—', note: 'Phase 4: commercial engine' },
];

export default function Dashboard() {
  return (
    <Shell>
      <h1 className="text-2xl font-bold text-primary">Operations dashboard</h1>
      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {TILES.map((t) => (
          <Card key={t.label}>
            <p className="text-sm text-text-muted">{t.label}</p>
            <p className="mt-2 text-3xl font-bold text-primary">{t.value}</p>
            <p className="mt-2 text-xs text-text-muted">{t.note}</p>
          </Card>
        ))}
      </div>
    </Shell>
  );
}
