import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@socialbook/common';
import { DigestModule } from './digest/digest.module';
import { DigestSchedulerController } from './digest-scheduler.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, DigestModule],
  controllers: [DigestSchedulerController],
})
export class DigestSchedulerApiModule {}
