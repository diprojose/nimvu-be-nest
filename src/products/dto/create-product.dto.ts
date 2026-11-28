import { CustomizationKind } from '@prisma/client';
import {
  IsEnum,
  ArrayMaxSize,
  MaxLength,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateVariantDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsInt()
  @Min(0)
  stock: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  price?: number;

  @IsString()
  @IsNotEmpty()
  sku: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  images?: string[];
}

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  slug?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsInt()
  @Min(0)
  stock: number;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  images?: string[];

  @IsNumber()
  @Min(0)
  @IsOptional()
  height?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  width?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  length?: number;

  @IsString()
  @IsOptional()
  longDescription?: string;

  @IsString()
  @IsOptional()
  categoryId?: string;

  @IsString()
  @IsOptional()
  universeId?: string;

  @IsBoolean()
  @IsOptional()
  isB2BOnly?: boolean;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  /** El cliente escribe su propia frase al comprarlo (tote personalizable). */
  @IsBoolean()
  @IsOptional()
  isCustomizable?: boolean;

  /** Frase del tote o nombre de mascota del plato (solo con isCustomizable). */
  @IsEnum(CustomizationKind)
  @IsOptional()
  customKind?: CustomizationKind;

  /** Piezas que el cliente pinta con la paleta; [] = sin eleccion de color. */
  @IsArray()
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(40, { each: true })
  @IsOptional()
  colorParts?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateVariantDto)
  @IsOptional()
  variants?: CreateVariantDto[];

  // Promoción temporal. Se aceptan null para poder quitarla desde el admin.
  @IsNumber()
  @Min(0)
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  discountPrice?: number | null;

  @IsDateString()
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  discountEndDate?: string | null;
}
