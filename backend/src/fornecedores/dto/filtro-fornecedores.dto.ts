import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginacaoFiltroDto } from '../../common/dto/paginacao-filtro.dto';
import { parseBooleanProperty } from '../../common/boolean.transform';
export class FiltroFornecedoresDto extends PaginacaoFiltroDto {
  @IsOptional() @IsString() @MaxLength(100) categoria?: string;
  @IsOptional() @IsString() @MaxLength(100) cidade?: string;
  @IsOptional()
  @Transform(parseBooleanProperty)
  @IsBoolean()
  ativo?: boolean;
}
