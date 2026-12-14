import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { ImportWorkerApiModule } from './import-worker.module';

async function bootstrap() {
  const app = await NestFactory.create(ImportWorkerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Import Worker API',
    description: 'Background book imports from Open Library (import.requested events)',
    path: 'api/docs/import-worker',
  }, 'import-worker');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
