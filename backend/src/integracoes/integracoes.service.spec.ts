import { HttpService } from '@nestjs/axios';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AxiosHeaders, type AxiosResponse } from 'axios';
import { of, throwError } from 'rxjs';
import { IntegracoesService } from './integracoes.service';

// Mock the Nest HTTP boundary; the application still uses its real HttpService.
jest.mock('@nestjs/axios', () => ({
  HttpService: class {
    get = jest.fn();
  },
}));

function setup(data: unknown) {
  const http = new HttpService();
  const response: AxiosResponse<unknown> = {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
  const get = jest.spyOn(http, 'get').mockReturnValue(of(response));
  return { service: new IntegracoesService(http), get };
}

const address = {
  cep: '01001-000',
  logradouro: 'Praça da Sé',
  complemento: '',
  bairro: 'Sé',
  localidade: 'São Paulo',
  uf: 'SP',
  ibge: '3550308',
};

describe('external address data (mocked HTTP)', () => {
  it('preserves the CEP response and cleans the requested postcode', async () => {
    const { service, get } = setup(address);
    await expect(service.buscarPorCep('01001-000')).resolves.toEqual(address);
    expect(get).toHaveBeenCalledWith('https://viacep.com.br/ws/01001000/json/');
  });
  it('keeps not-found separate from an invalid external response', async () => {
    await expect(
      setup({ erro: true }).service.buscarPorCep('01001000'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it.each([
    null,
    [],
    'invalid',
    { ...address, uf: 42 },
    { ...address, ibge: {} },
  ])('rejects malformed CEP data %j', async (data) => {
    await expect(
      setup(data).service.buscarPorCep('01001000'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('keeps geocode strings and reuses the cached result', async () => {
    const { service, get } = setup([{ lat: '-23.55', lon: '-46.63' }]);
    const expected = { lat: '-23.55', lon: '-46.63' };
    await expect(
      service.obterCoordenadas('Sé', 'São Paulo', 'SP'),
    ).resolves.toEqual(expected);
    await expect(
      service.obterCoordenadas('Sé', 'São Paulo', 'SP'),
    ).resolves.toEqual(expected);
    expect(get).toHaveBeenCalledTimes(1);
  });
  it.each([
    null,
    {},
    [],
    [null],
    [{ lat: 'invalid', lon: '-46.63' }],
    [{ lat: {}, lon: [] }],
  ])(
    'keeps the unavailable-geocode fallback for malformed data %j',
    async (data) => {
      await expect(
        setup(data).service.obterCoordenadas('Sé', 'São Paulo', 'SP'),
      ).resolves.toEqual({ lat: null, lon: null });
    },
  );
  it('keeps the unavailable-geocode fallback for HTTP failures', async () => {
    const { service, get } = setup(null);
    get.mockReturnValue(throwError(() => new Error('mock network failure')));
    await expect(
      service.obterCoordenadas('Sé', 'São Paulo', 'SP'),
    ).resolves.toEqual({ lat: null, lon: null });
  });
});
