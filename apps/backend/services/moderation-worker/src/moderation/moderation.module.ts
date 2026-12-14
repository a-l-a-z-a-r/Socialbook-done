import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { Flag, FlagSchema } from './flag.schema';
import { ModerationWorker } from './moderation-worker.service';

@Module({
  imports: [QueueModule, MongooseModule.forFeature([{ name: Flag.name, schema: FlagSchema }])],
  providers: [ModerationWorker],
  exports: [ModerationWorker],
})
export class ModerationModule {}
