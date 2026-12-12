import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { BooklistsController } from './booklists/booklists.controller';
import { BooklistsModule } from './booklists/booklists.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, BooklistsModule],
  controllers: [BooklistsController],
  providers: [KeycloakAuthGuard],
})
export class BooklistsApiModule {}
