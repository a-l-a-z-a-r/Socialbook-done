import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString } from 'class-validator';

export class BookReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rating?: number;

  @ApiProperty()
  @IsOptional()
  @IsString()
  review?: string;

  @ApiProperty()
  @IsOptional()
  @IsString()
  genre?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ format: 'uri' })
  @IsOptional()
  @IsString()
  coverUrl?: string;
}

export class CommentDto {
  @ApiProperty()
  @IsString()
  message!: string;
}

export class CreateReviewDto {
  @ApiPropertyOptional({ deprecated: true, description: 'The subject comes from the signed-in account.' })
  @IsOptional()
  @IsString()
  user?: string;

  @ApiProperty()
  @IsString()
  book!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsNumber()
  rating!: number;

  @ApiProperty()
  @IsString()
  review!: string;

  @ApiProperty()
  @IsString()
  genre!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ format: 'uri' })
  @IsOptional()
  @IsString()
  coverUrl?: string;
}

export class ImportDto {
  @ApiProperty()
  @IsString()
  query!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  source?: string;
}

export class ReplyDto {
  @ApiProperty()
  @IsString()
  message!: string;

  @ApiProperty()
  @IsString()
  reviewId!: string;
}
