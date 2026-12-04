import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginacaoFiltroDto } from '../../common/dto/paginacao-filtro.dto';
import { parseBooleanProperty } from '../../common/boolean.transform';
export class FiltroNotificacoesDto extends PaginacaoFiltroDto {
  @IsOptional()
  @Transform(parseBooleanProperty)
  @IsBoolean()
  lida?: boolean;
}
