import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { SearchIndexerApiModule } from './search-indexer.module';

async function bootstrap() {
  const app = await NestFactory.create(SearchIndexerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Search API',
    description: 'Full-text search over reviews, indexed in batches from review.created events',
    path: 'api/docs/search-indexer',
  }, 'search-indexer');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
