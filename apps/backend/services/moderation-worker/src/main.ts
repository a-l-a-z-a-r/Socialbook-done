import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { ModerationWorkerApiModule } from './moderation-worker.module';

async function bootstrap() {
  const app = await NestFactory.create(ModerationWorkerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Moderation Worker API',
    description: 'Rule-based checks of new reviews and comments; publishes review.flagged',
    path: 'api/docs/moderation-worker',
  }, 'moderation-worker');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
