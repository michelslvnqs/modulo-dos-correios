# Módulo dos Correios Terra Protege

API HTTP simples, com implementações em **JavaScript (Node.js)** e **Python**,
sem dependências externas, para usar o modelo de estimativa de frete recuperado
do simulador de setembro de 2026. Escolha o runtime que preferir: as rotas,
parâmetros e respostas de cotação são os mesmos.

**Retorna estimativas históricas com base declarada em 2020. Não consulta os
Correios, não oferece preços ou prazos atuais e não é um produto oficial.**

## Executar

Baixe o projeto:

```sh
git clone https://github.com/michelslvnqs/modulo-dos-correios.git
cd modulo-dos-correios
```

### JavaScript / Node.js

Requer Node.js 22 ou superior; testado com Node.js 24. Não precisa executar
`npm install`, pois usa apenas módulos nativos.

```sh
npm start
```

Também pode executar diretamente: `node api.js`.

### Python

Requer Python 3.12 ou superior.

```sh
python api.py
```

No Linux, o comando pode ser `python3 api.py`.

As duas versões abrem em `http://127.0.0.1:8000`. Execute uma por vez ou configure
portas diferentes usando `PORT`. Configure o endereço por `HOST`.
O código publicado precisa ser executado ou hospedado para receber requisições;
o repositório GitHub, por si só, não hospeda essa API.

Também é possível usar o cálculo diretamente em outro projeto JavaScript:

```js
const { cotar } = require('./calculo.js');
const resultado = cotar({
  cep_destino: '47300-000', peso_kg: 0.5,
  comprimento_cm: 20, largura_cm: 15, altura_cm: 10,
});
console.log(resultado.modalidades);
```

## Calcular um frete

```sh
curl -X POST http://127.0.0.1:8000/v1/cotacoes \
  -H 'Content-Type: application/json' \
  -d '{"cep_destino":"47300-000","peso_kg":0.5,"comprimento_cm":20,"largura_cm":15,"altura_cm":10,"margem_percentual":35}'
```

No PowerShell, também é possível:

```powershell
$dados = @{ cep_destino = '47300-000'; peso_kg = 0.5; comprimento_cm = 20; largura_cm = 15; altura_cm = 10 }
Invoke-RestMethod -Uri 'http://127.0.0.1:8000/v1/cotacoes' -Method Post -ContentType 'application/json' -Body ($dados | ConvertTo-Json)
```

Trecho da resposta desse exemplo:

```json
{
  "versao_modelo": "legado-2026-base-2020",
  "estimativa_historica": true,
  "moeda": "BRL",
  "cep_origem": "05404014",
  "cep_destino": "47300000",
  "regiao": "BA - INTERIOR",
  "peso_cubico_kg": 0.5,
  "peso_tarifado_kg": 1,
  "dimensao_especial": false,
  "margem_percentual": 35.0,
  "modalidades": [
    {"modalidade":"padrao","referencia":"PAC","valor":32.52,"valor_correios_estimado":24.09,"prazo_historico":"14 - 18 Dias"},
    {"modalidade":"expresso","referencia":"SEDEX","valor":63.97,"valor_correios_estimado":47.39,"prazo_historico":"5 - 10 Dias"}
  ]
}
```

A resposta completa também inclui `avisos` sobre as limitações do modelo.

### Parâmetros

| Campo | Tipo | Regra |
| --- | --- | --- |
| `cep_destino` | string | Obrigatório; 8 dígitos, com hífen opcional |
| `peso_kg` | número | Obrigatório; 0,01 a 30 kg |
| `comprimento_cm` | número | Obrigatório; 1 a 1000 cm |
| `largura_cm` | número | Obrigatório; 1 a 1000 cm |
| `altura_cm` | número | Obrigatório; 1 a 1000 cm |
| `margem_percentual` | número | Opcional; 0 a 100; padrão 35 |

O peso tarifado também deve ser de até 30 kg. Os limites numéricos da API são
validações de entrada, não garantias de aceitação comercial de uma embalagem.
Campos desconhecidos são rejeitados para evitar cálculos com opções ignoradas.
Use ponto decimal no JSON. O CEP de origem é fixo: **05404-014, São Paulo/SP**.

### Rotas e erros

| Método | Rota | Resultado |
| --- | --- | --- |
| GET | `/` | Instruções e exemplo |
| GET | `/health` | Estado do serviço e versão do modelo |
| GET | `/v1/regioes` | 53 regiões aproximadas disponíveis |
| POST | `/v1/cotacoes` | Estimativas padrão e expressa |

Erros retornam JSON no formato `{"erro":"mensagem"}`: 400 para corpo inválido,
408 para tempo de leitura excedido, 413 para corpo maior que 4096 bytes,
415 para tipo de conteúdo incorreto, 422 para parâmetros inválidos,
404 para rota inexistente e 405 para GET na rota de cotação.

## Modelo e procedência

As duas implementações compartilham `tarifas.json` (preços) e `faixas.json`
(faixas de CEP). As quatro tabelas em `tarifas.json` foram extraídas sem alteração de valores do
arquivo `simulador_frete.html`, recuperado em dezembro de 2026 e cuja última
alteração informada era de 24/09/2026. O próprio HTML identifica sua base como 2020.
Essa identificação não comprova a vigência ou a origem oficial das tarifas.

O estudo anterior, em uma planilha chamada “Frete Brasil”, registrava preços por
peso e região, incluindo o CEP 47300-000. A API usa as tabelas do HTML de 2026;
não reconstrói os degraus variáveis observados na planilha original de 2020.

Regras preservadas do comportamento efetivo do HTML:

- Preço histórico = base do primeiro kg + (peso arredondado para cima − 1) × adicional por kg.
- Peso cúbico = comprimento × largura × altura / 6000.
- Se o peso cúbico exceder 1 kg, usa o maior entre ele e o peso real; caso contrário,
  usa o real. O comentário do HTML falava em 5 kg, mas não refletia o código.
- Qualquer dimensão acima de 70 cm seleciona a tabela especial.
- Estimativa de base Correios = preço histórico / 1,35.
- Valor com margem = base estimada × (1 + margem / 100).

Com margem padrão de 35%, o resultado preserva o preço da tabela do HTML.
A opção de margem agora é aplicada: no HTML ela era lida, mas ignorada.
O arredondamento monetário usa duas casas decimais, com meio centavo para cima.

O mapeamento de CEP reproduz as aproximações do HTML, com uma correção para a
faixa paulista 10000–10999, anteriormente omitida. Não consulta endereços nem
valida a existência do CEP. Não verifica contratos, serviços adicionais,
restrições comerciais de dimensões ou disponibilidade de PAC/SEDEX.

## Testar

JavaScript:

```sh
npm test
```

Python:

```sh
python -m unittest -v
```

Os testes exercitam valores de referência, margem, arredondamento de peso,
cubagem, dimensão especial, faixas de CEP e requisições HTTP reais em porta local
temporária, incluindo entradas inválidas. Se Node.js também estiver instalado,
a suíte Python compara os resultados completos das duas implementações em
**5.520 cenários**. Sem Node.js, somente esse teste de paridade é pulado.
O parser JSON nativo do Node.js rejeita `NaN` e `Infinity` como JSON inválido
(400); o Python rejeita esses valores durante a validação numérica (422).

## Docker e hospedagem

JavaScript:

```sh
docker build -f Dockerfile.node -t correios-terra-protege-node .
docker run --rm -p 127.0.0.1:8000:8000 correios-terra-protege-node
```

Python:

```sh
docker build -t correios-terra-protege .
docker run --rm -p 127.0.0.1:8000:8000 correios-terra-protege
```

Os servidores usam os módulos HTTP nativos de cada runtime. Para
exposição pública, use um proxy com HTTPS, limites de conexões e de requisições.
A API não exige autenticação e não habilita CORS; clientes de backend e de linha
de comando podem acessá-la. Não há persistência de cotações.
