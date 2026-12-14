import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { ImportsModule } from './imports/imports.module';
import { ImportWorkerController } from './import-worker.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, ImportsModule],
  controllers: [ImportWorkerController],
  providers: [KeycloakAuthGuard],
})
export class ImportWorkerApiModule {}
