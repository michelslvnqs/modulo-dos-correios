'use strict';

const http = require('node:http');
const { TextDecoder } = require('node:util');
const { cotar, TABELAS, VERSAO } = require('./calculo.js');
const MAX_BODY = 4096;

function responder(res, status, corpo) {
  if (res.writableEnded || res.destroyed) return;
  const conteudo = Buffer.from(JSON.stringify(corpo));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': conteudo.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  });
  res.end(conteudo);
}

function atender(req, res) {
  // O parser HTTP do Node já valida o formato básico da requisição.
  const rota = req.url.split('?')[0];
  if (req.method === 'GET') {
    if (rota === '/health') responder(res, 200, { status: 'ok', versao_modelo: VERSAO });
    else if (rota === '/v1/regioes') responder(res, 200, { regioes: Object.keys(TABELAS.dataPadrao).sort(), aproximadas: true });
    else if (rota === '/') responder(res, 200, {
      nome: 'Módulo dos Correios Terra Protege',
      versao_modelo: VERSAO,
      rotas: { 'GET /health': 'Estado do serviço', 'GET /v1/regioes': 'Regiões históricas', 'POST /v1/cotacoes': 'Estimar frete' },
      exemplo: { cep_destino: '47300-000', peso_kg: 0.5, comprimento_cm: 20, largura_cm: 15, altura_cm: 10 },
      aviso: 'Estimativas históricas, sem integração com a API oficial dos Correios.',
    });
    else if (rota === '/v1/cotacoes') responder(res, 405, { erro: 'Use POST para calcular uma cotação.' });
    else responder(res, 404, { erro: 'Rota não encontrada.' });
    return;
  }
  if (req.method !== 'POST') {
    responder(res, 405, { erro: 'Método não permitido.' });
    return;
  }
  if (rota !== '/v1/cotacoes') {
    responder(res, 404, { erro: 'Rota não encontrada.' });
    return;
  }
  if (req.headers['transfer-encoding']) {
    responder(res, 400, { erro: 'Envie Content-Length; Transfer-Encoding não é suportado.' });
    return;
  }
  if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    responder(res, 415, { erro: 'Use Content-Type: application/json.' });
    return;
  }
  const tamanho = req.headers['content-length'];
  if (!tamanho || !/^[0-9]+$/.test(tamanho)) {
    responder(res, 400, { erro: 'Content-Length ausente ou inválido.' });
    return;
  }
  if (Number(tamanho) > MAX_BODY) {
    responder(res, 413, { erro: 'Corpo limitado a 4096 bytes.' });
    return;
  }
  const chunks = [];
  let recebido = 0;
  const timer = setTimeout(() => {
    responder(res, 408, { erro: 'Tempo de leitura excedido.' });
  }, 10000);
  res.once('close', () => clearTimeout(timer));
  req.on('error', () => responder(res, 400, { erro: 'JSON inválido ou incompleto.' }));
  req.on('data', chunk => {
    if (res.writableEnded) return;
    recebido += chunk.length;
    if (recebido > MAX_BODY) responder(res, 413, { erro: 'Corpo limitado a 4096 bytes.' });
    else chunks.push(chunk);
  });
  req.on('end', () => {
    clearTimeout(timer);
    if (res.writableEnded) return;
    let dados;
    try {
      dados = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      responder(res, 400, { erro: 'JSON inválido ou incompleto.' });
      return;
    }
    try {
      responder(res, 200, cotar(dados));
    } catch (erro) {
      if (erro instanceof TypeError) responder(res, 422, { erro: erro.message });
      else responder(res, 500, { erro: 'Falha interna ao calcular a cotação.' });
    }
  });
}

function criarServidor() {
  return http.createServer({ headersTimeout: 10000, requestTimeout: 15000, maxHeaderSize: 16384 }, atender);
}

if (require.main === module) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8000);
  const servidor = criarServidor();
  servidor.on('error', erro => { console.error(erro.message); process.exitCode = 1; });
  servidor.listen(port, host, () => console.log(`API em http://${host}:${servidor.address().port}`));
  for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => servidor.close());
}

module.exports = { criarServidor };
