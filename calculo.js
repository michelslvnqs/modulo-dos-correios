'use strict';

const TABELAS = require('./tarifas.json');
const FAIXAS = require('./faixas.json');
const VERSAO = 'legado-2026-base-2020';
const ORIGEM = '05404014';

function resolverRegiao(cep) {
  if (typeof cep !== 'string' || !/^[0-9]{5}-?[0-9]{3}$/.test(cep) || /\s/.test(cep)) {
    throw new TypeError('cep_destino deve ter 8 dígitos, com hífen opcional.');
  }
  const numero = Number(cep.replace('-', ''));
  for (const [inicio, fim, uf, capitalFim] of FAIXAS) {
    if (numero < inicio || numero > fim) continue;
    let capital = numero <= capitalFim;
    if (uf === 'SP' && numero >= 8000000 && numero <= 8499999) capital = true;
    if (uf === 'GO') capital = numero >= 74000000 && numero <= 74899999;
    return `${uf} - ${capital ? 'CAPITAL' : 'INTERIOR'}`;
  }
  throw new TypeError('CEP fora das faixas disponíveis na tabela histórica.');
}

function numero(dados, campo, minimo, maximo, padrao) {
  const valor = Object.hasOwn(dados, campo) ? dados[campo] : padrao;
  if (typeof valor !== 'number') throw new TypeError(`${campo} deve ser um número JSON.`);
  if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
    throw new TypeError(`${campo} deve estar entre ${minimo} e ${maximo}.`);
  }
  return valor;
}

// Representa o decimal recebido como fração para evitar diferenças de centavos
// e de degraus de peso causadas por operações com ponto flutuante.
function fracao(valor) {
  const [mantissa, expoente = '0'] = String(valor).toLowerCase().split('e');
  const [inteira, decimal = ''] = mantissa.split('.');
  const escala = decimal.length - Number(expoente);
  const numerador = BigInt(inteira + decimal);
  return escala >= 0
    ? [numerador, 10n ** BigInt(escala)]
    : [numerador * 10n ** BigInt(-escala), 1n];
}

function arredondar(numerador, denominador, casas, meioPar = false) {
  const fator = 10n ** BigInt(casas);
  const escalado = numerador * fator;
  let inteiro = escalado / denominador;
  const restoDobrado = (escalado % denominador) * 2n;
  if (restoDobrado > denominador ||
      (restoDobrado === denominador && (!meioPar || inteiro % 2n !== 0n))) inteiro += 1n;
  return Number(inteiro) / Number(fator);
}

function cotar(dados) {
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
    throw new TypeError('O corpo deve ser um objeto JSON.');
  }
  const campos = new Set(['cep_destino', 'peso_kg', 'comprimento_cm', 'largura_cm', 'altura_cm', 'margem_percentual']);
  const desconhecidos = Object.keys(dados).filter(campo => !campos.has(campo)).sort();
  if (desconhecidos.length) throw new TypeError(`Campos desconhecidos: ${desconhecidos.join(', ')}`);
  const regiao = resolverRegiao(dados.cep_destino);
  const peso = numero(dados, 'peso_kg', 0.01, 30);
  const comp = numero(dados, 'comprimento_cm', 1, 1000);
  const larg = numero(dados, 'largura_cm', 1, 1000);
  const alt = numero(dados, 'altura_cm', 1, 1000);
  const margem = numero(dados, 'margem_percentual', 0, 100, 35);
  const [cn, cd] = fracao(comp);
  const [ln, ld] = fracao(larg);
  const [an, ad] = fracao(alt);
  const cubicoN = cn * ln * an;
  const cubicoD = cd * ld * ad * 6000n;
  // Equivale ao maior peso arredondado para cima; abaixo de 1 kg cúbico,
  // o peso real positivo já determina pelo menos 1 kg tarifado.
  const tarifado = Math.max(Math.ceil(peso), Number((cubicoN + cubicoD - 1n) / cubicoD));
  if (tarifado > 30) throw new TypeError('Peso tarifado acima do limite de 30 kg desta API.');
  const especial = Math.max(comp, larg, alt) > 70;
  const [mn, md] = fracao(margem);
  const modalidades = [
    ['padrao', 'dataPadrao', 'PAC'], ['expresso', 'dataExpressa', 'SEDEX'],
  ].map(([nome, tabela, referencia]) => {
    const tarifa = TABELAS[tabela + (especial ? '70' : '')][regiao];
    // As tabelas têm duas casas decimais. Mantém os valores em centavos.
    const centavos = BigInt(Math.round(tarifa.base * 100)) +
      BigInt(tarifado - 1) * BigInt(Math.round(tarifa.kg_extra * 100));
    return {
      modalidade: nome,
      referencia,
      valor: arredondar(centavos * (100n * md + mn), 13500n * md, 2),
      valor_correios_estimado: arredondar(centavos, 135n, 2),
      prazo_historico: tarifa.prazo,
    };
  });
  return {
    versao_modelo: VERSAO,
    estimativa_historica: true,
    moeda: 'BRL',
    cep_origem: ORIGEM,
    cep_destino: dados.cep_destino.replace('-', ''),
    regiao,
    peso_cubico_kg: arredondar(cubicoN, cubicoD, 4, true),
    peso_tarifado_kg: tarifado,
    dimensao_especial: especial,
    margem_percentual: margem,
    modalidades,
    avisos: [
      'Estimativa com tabelas históricas; não é cotação oficial ou atual dos Correios.',
      'Modelo simplificado de 2026; não reproduz todas as faixas observadas em 2020.',
      'Capital/interior por faixas aproximadas de CEP; existência do CEP não verificada.',
      'Limites comerciais de dimensões e disponibilidade dos serviços não são verificados.',
    ],
  };
}

module.exports = { cotar, resolverRegiao, TABELAS, VERSAO, ORIGEM };
