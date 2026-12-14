import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { FeedFanoutApiModule } from './feed-fanout.module';

async function bootstrap() {
  const app = await NestFactory.create(FeedFanoutApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Timeline API',
    description: 'Per-reader activity timelines, written ahead of time by fanning events out to followers',
    path: 'api/docs/feed-fanout',
  }, 'feed-fanout');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
