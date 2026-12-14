import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '@socialbook/common';
import { CoversModule } from './covers/covers.module';
import { CoverThumbnailerController } from './cover-thumbnailer.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, CoversModule],
  controllers: [CoverThumbnailerController],
})
export class CoverThumbnailerApiModule {}
