import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { DigestSchedulerApiModule } from './digest-scheduler.module';

async function bootstrap() {
  const app = await NestFactory.create(DigestSchedulerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Weekly Digest API',
    description: 'Tallies review.created events and publishes one digest.weekly event per reader every week',
    path: 'api/docs/digest-scheduler',
  }, 'digest-scheduler');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
