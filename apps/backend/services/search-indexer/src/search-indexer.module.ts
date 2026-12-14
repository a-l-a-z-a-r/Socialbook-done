import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { SearchModule } from './search/search.module';
import { SearchIndexerController } from './search-indexer.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, SearchModule],
  controllers: [SearchIndexerController],
  providers: [KeycloakAuthGuard],
})
export class SearchIndexerApiModule {}
