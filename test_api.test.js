'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { cotar, resolverRegiao, TABELAS } = require('./calculo.js');
const { criarServidor } = require('./api.js');

const EXEMPLO = { cep_destino: '47300-000', peso_kg: 0.5, comprimento_cm: 20, largura_cm: 15, altura_cm: 10 };

test('valores de referência do HTML', () => {
  const resultado = cotar(EXEMPLO);
  assert.equal(resultado.regiao, 'BA - INTERIOR');
  assert.equal(resultado.peso_tarifado_kg, 1);
  assert.deepEqual(resultado.modalidades.map(m => m.valor), [32.52, 63.97]);
});

test('degrau de peso e centavos', () => {
  const resultado = cotar({ ...EXEMPLO, peso_kg: 1.01 });
  assert.equal(resultado.peso_tarifado_kg, 2);
  assert.equal(resultado.modalidades[0].valor, 43.61);
});

test('margem configurável sem arredondamento intermediário', () => {
  for (const [margem, valor] of [[0, 24.09], [35, 32.52], [100, 48.18]]) {
    assert.equal(cotar({ ...EXEMPLO, margem_percentual: margem }).modalidades[0].valor, valor);
  }
});

test('limite exato de dimensão especial', () => {
  const dados = { ...EXEMPLO, largura_cm: 1, altura_cm: 1 };
  assert.equal(cotar({ ...dados, comprimento_cm: 70 }).dimensao_especial, false);
  const especial = cotar({ ...dados, comprimento_cm: 71 });
  assert.equal(especial.dimensao_especial, true);
  assert.equal(especial.modalidades[0].valor, 111.52);
});

test('cubagem legada e limite de 30 kg', () => {
  const resultado = cotar({ ...EXEMPLO, comprimento_cm: 30, largura_cm: 20, altura_cm: 20 });
  assert.equal(resultado.peso_cubico_kg, 2);
  assert.equal(resultado.peso_tarifado_kg, 2);
  assert.throws(() => cotar({ ...EXEMPLO, comprimento_cm: 100, largura_cm: 100, altura_cm: 100 }));
});

test('dimensões decimais não criam quilo adicional por ponto flutuante', () => {
  const resultado = cotar({ ...EXEMPLO, comprimento_cm: 37.5, largura_cm: 32, altura_cm: 10 });
  assert.equal(resultado.peso_tarifado_kg, 2);
});

test('faixas especiais de CEP', () => {
  for (const [cep, regiao] of [['10000000', 'SP - INTERIOR'], ['08000000', 'SP - CAPITAL'],
    ['74000000', 'GO - CAPITAL'], ['72800000', 'GO - INTERIOR'], ['73000000', 'DF - CAPITAL'], ['69400000', 'AM - INTERIOR']]) {
    assert.equal(resolverRegiao(cep), regiao);
  }
});

test('53 regiões em todas as tabelas', () => {
  const regioes = Object.keys(TABELAS.dataPadrao).sort();
  assert.equal(regioes.length, 53);
  for (const tabela of Object.values(TABELAS)) assert.deepEqual(Object.keys(tabela).sort(), regioes);
});

test('rejeita tipos, limites, campos desconhecidos e CEP inválido', () => {
  const casos = [null, [], {}, { ...EXEMPLO, cep_destino: '47300' }, { ...EXEMPLO, cep_destino: '47300-000\n' },
    { ...EXEMPLO, cep_destino: '47300-000\r' },
    { ...EXEMPLO, cep_destino: '00000000' }, { ...EXEMPLO, peso_kg: true }, { ...EXEMPLO, peso_kg: '1' },
    { ...EXEMPLO, peso_kg: NaN }, { ...EXEMPLO, peso_kg: Infinity }, { ...EXEMPLO, peso_kg: 0 },
    { ...EXEMPLO, peso_kg: 31 }, { ...EXEMPLO, largura_cm: -1 }, { ...EXEMPLO, margem_percentual: 101 },
    { ...EXEMPLO, margem_percentual: null }, { ...EXEMPLO, cep_origem: '30000000' }];
  for (const caso of casos) assert.throws(() => cotar(caso), TypeError);
});

let servidor;
let porta;
before(async () => {
  servidor = criarServidor();
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  porta = servidor.address().port;
});
after(() => new Promise(resolve => servidor.close(resolve)));

function request(method, path, body, headers = {}) {
  if (body !== undefined && !Object.keys(headers).some(h => h.toLowerCase() === 'content-length')) {
    headers = { ...headers, 'Content-Length': Buffer.byteLength(body) };
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: porta, method, path, headers }, res => {
      const partes = [];
      res.on('data', parte => partes.push(parte));
      res.on('error', reject);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(partes).toString()) }); }
        catch (erro) { reject(erro); }
      });
    });
    req.setTimeout(3000, () => req.destroy(new Error('Timeout do teste')));
    req.on('error', reject);
    req.end(body);
  });
}

test('cotação por HTTP real', async () => {
  const resposta = await request('POST', '/v1/cotacoes', JSON.stringify(EXEMPLO), { 'Content-Type': 'application/json' });
  assert.equal(resposta.status, 200);
  assert.deepEqual(resposta.body, cotar(EXEMPLO));
  assert.match(resposta.headers['content-type'], /application\/json/);
});

test('rotas públicas e erros de rota/método', async () => {
  for (const rota of ['/', '/health', '/v1/regioes']) assert.equal((await request('GET', rota)).status, 200);
  assert.equal((await request('GET', '/nao-existe')).status, 404);
  assert.equal((await request('GET', '/v1/cotacoes')).status, 405);
  assert.equal((await request('POST', '/nao-existe')).status, 404);
  assert.equal((await request('PUT', '/v1/cotacoes')).status, 405);
});

test('erros de conteúdo, JSON, validação e tamanho', async () => {
  const casos = [
    ['{}', 'text/plain', 415], ['{', 'application/json', 400], ['{}', 'application/json', 422],
    ['[]', 'application/json', 422], [' '.repeat(4097), 'application/json', 413],
    [JSON.stringify({ ...EXEMPLO, peso_kg: null }), 'application/json', 422],
    ['{"peso_kg":NaN}', 'application/json', 400],
  ];
  for (const [body, tipo, status] of casos) {
    const resposta = await request('POST', '/v1/cotacoes', body, { 'Content-Type': tipo });
    assert.equal(resposta.status, status);
    assert.equal(typeof resposta.body.erro, 'string');
  }
});

test('JSON com charset e query string', async () => {
  const resposta = await request('POST', '/v1/cotacoes?teste=1', JSON.stringify(EXEMPLO), { 'Content-Type': 'application/json; charset=utf-8' });
  assert.equal(resposta.status, 200);
});

test('rejeita bytes UTF-8 inválidos', async () => {
  const resposta = await request('POST', '/v1/cotacoes', Buffer.from([0xff]), { 'Content-Type': 'application/json' });
  assert.equal(resposta.status, 400);
});
