import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAdminService, KeycloakAuthGuard } from '@socialbook/common';
import { KeycloakAuthService } from './auth/keycloak-auth.service';
import { RolesGuard } from './auth/roles.guard';
import { ProfilesModule } from './profiles/profiles.module';
import { UsersController } from './users.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, ProfilesModule],
  controllers: [UsersController],
  providers: [
    KeycloakAdminService,
    KeycloakAuthService,
    RolesGuard,
    KeycloakAuthGuard,
  ],
})
export class UsersApiModule {}
