import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { QueueModule } from '@socialbook/common/queue';
import { Thumbnail, ThumbnailSchema } from './thumbnail.schema';
import { ThumbnailerService } from './thumbnailer.service';

@Module({
  imports: [QueueModule, MongooseModule.forFeature([{ name: Thumbnail.name, schema: ThumbnailSchema }])],
  providers: [ThumbnailerService],
  exports: [ThumbnailerService],
})
export class CoversModule {}
