import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsNumber, IsOptional, IsString } from 'class-validator';

export class AdminUserStatusDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
}

export class LoginDto {
  @ApiProperty()
  @IsString()
  username!: string;

  @ApiProperty({ format: 'password', writeOnly: true })
  @IsString()
  password!: string;
}

export class ProfileImageDto {
  @ApiProperty({ format: 'uri' })
  @IsString()
  imageUrl!: string;
}

export class RefreshTokenDto {
  @ApiProperty({ writeOnly: true })
  @IsString()
  refresh_token!: string;
}

export class SignupDto {
  @ApiProperty()
  @IsString()
  username!: string;

  @ApiProperty({ format: 'email' })
  @IsEmail()
  email!: string;

  @ApiProperty({ format: 'password', writeOnly: true })
  @IsString()
  password!: string;

  @ApiProperty()
  @IsString()
  firstName!: string;

  @ApiProperty()
  @IsString()
  lastName!: string;

  @ApiPropertyOptional({ deprecated: true, description: 'Accepted for older clients and discarded.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  age?: number;
}
