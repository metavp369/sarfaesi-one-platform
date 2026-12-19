import { Global, Module } from '@nestjs/common';
import { PostgresAssetSearchAdapter } from './postgres-asset-search.adapter.js';
import { ASSET_SEARCH } from './search.port.js';

@Global()
@Module({
  providers: [{ provide: ASSET_SEARCH, useClass: PostgresAssetSearchAdapter }],
  exports: [ASSET_SEARCH],
})
export class SearchModule {}
