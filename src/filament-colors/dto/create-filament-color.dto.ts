import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export class CreateFilamentColorDto {
  /** Como lo ve el cliente: "Arena", "Azul petróleo". */
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name: string;

  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'El color debe tener el formato #RRGGBB',
  })
  hex: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsInt()
  @IsOptional()
  order?: number;
}
