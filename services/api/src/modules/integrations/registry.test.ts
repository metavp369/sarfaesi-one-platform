import { describe, expect, it } from 'vitest';
import type { ConnectorDescriptor } from './connector.js';
import { ALL_CONNECTORS, ConnectorRegistry, gate } from './registry.js';

const base = ALL_CONNECTORS[0]!.descriptor;
const withPolicy = (
  compliance: Partial<ConnectorDescriptor['compliance']>,
): ConnectorDescriptor => ({
  ...base,
  compliance: { ...base.compliance, ...compliance },
});

describe('compliance gate', () => {
  it('blocks every shipped connector, even when an operator enables all of them', () => {
    const all = new Set(ALL_CONNECTORS.map((c) => c.descriptor.id));
    const registry = new ConnectorRegistry(ALL_CONNECTORS, all);
    for (const c of registry.list()) {
      expect(registry.decide(c.descriptor.id)).toMatchObject({ runnable: false });
      expect(c.descriptor.compliance.permissionReference).toBeNull();
    }
  });

  it('needs both a recorded permission and the operator switch', () => {
    const permitted = withPolicy({ permissionReference: 'PSBA-DSA-TEST' });
    expect(gate(permitted, new Set())).toMatchObject({ runnable: false });
    expect(gate(permitted, new Set([base.id]))).toEqual({ runnable: true });
    expect(gate(withPolicy({ policy: 'permitted' }), new Set([base.id]))).toEqual({
      runnable: true,
    });
    expect(gate(withPolicy({ policy: 'not_reviewed' }), new Set([base.id]))).toMatchObject({
      runnable: false,
      reason: 'Source terms have not been reviewed',
    });
  });

  it('has one connector per planned source', () => {
    expect(ALL_CONNECTORS.map((c) => c.descriptor.id)).toEqual([
      'auction-platforms/baanknet',
      'banks/sbi',
      'banks/bob',
      'banks/canara',
      'banks/union-bank',
    ]);
  });
});
