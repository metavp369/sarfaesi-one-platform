import {
  BAANKNET_DESCRIPTOR,
  BaanknetConnector,
} from './auction-platforms/baanknet/baanknet.connector.js';
import {
  BANK_OF_BARODA_CONNECTOR,
  CANARA_BANK_CONNECTOR,
  SBI_CONNECTOR,
  UNION_BANK_CONNECTOR,
} from './banks/banks.js';
import type { ConnectorDescriptor, SourceConnector } from './connector.js';

export const ALL_CONNECTORS: SourceConnector[] = [
  new BaanknetConnector(),
  SBI_CONNECTOR,
  BANK_OF_BARODA_CONNECTOR,
  CANARA_BANK_CONNECTOR,
  UNION_BANK_CONNECTOR,
];

export type GateDecision = { runnable: true } | { runnable: false; reason: string };

/**
 * The compliance gate. A connector runs only when both are true:
 * 1. an operator listed it in INGESTION_ENABLED_CONNECTORS, and
 * 2. its terms permit automated collection, or the descriptor names the
 *    written permission we hold.
 * Neither alone is enough, so a config change cannot switch on a source we
 * have no right to collect from, and a code change alone does not start one.
 */
export function gate(
  descriptor: ConnectorDescriptor,
  enabledIds: ReadonlySet<string>,
): GateDecision {
  const { compliance } = descriptor;
  if (compliance.policy !== 'permitted' && !compliance.permissionReference) {
    return {
      runnable: false,
      reason:
        compliance.policy === 'not_reviewed'
          ? 'Source terms have not been reviewed'
          : 'Source terms require written permission and none is recorded',
    };
  }
  if (!enabledIds.has(descriptor.id)) {
    return { runnable: false, reason: 'Not listed in INGESTION_ENABLED_CONNECTORS' };
  }
  return { runnable: true };
}

export class ConnectorRegistry {
  private readonly byId: Map<string, SourceConnector>;

  constructor(
    connectors: SourceConnector[],
    private readonly enabledIds: ReadonlySet<string>,
  ) {
    this.byId = new Map(connectors.map((c) => [c.descriptor.id, c]));
  }

  list(): SourceConnector[] {
    return [...this.byId.values()];
  }

  get(id: string): SourceConnector | undefined {
    return this.byId.get(id);
  }

  decide(id: string): GateDecision {
    const c = this.byId.get(id);
    if (!c) return { runnable: false, reason: `Unknown connector ${id}` };
    return gate(c.descriptor, this.enabledIds);
  }
}

export { BAANKNET_DESCRIPTOR };
