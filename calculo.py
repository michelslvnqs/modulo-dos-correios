"""Estimativa histórica extraída do simulador HTML de setembro de 2026."""

import json
import re
from decimal import Decimal, ROUND_CEILING, ROUND_HALF_UP
from pathlib import Path

TABELAS = json.loads(Path(__file__).with_name("tarifas.json").read_text(encoding="utf-8"))
VERSAO = "legado-2026-base-2020"
ORIGEM = "05404014"

# Limites do HTML original; são aproximações de capital/interior, não uma base
# oficial de endereços. SP inclui a faixa 10000–10999, omitida no HTML.
FAIXAS = json.loads(Path(__file__).with_name("faixas.json").read_text(encoding="utf-8"))


def resolver_regiao(cep):
    if not isinstance(cep, str) or not re.fullmatch(r"[0-9]{5}-?[0-9]{3}", cep):
        raise ValueError("cep_destino deve ter 8 dígitos, com hífen opcional.")
    numero = int(cep.replace("-", ""))
    for inicio, fim, uf, capital_fim in FAIXAS:
        if inicio <= numero <= fim:
            capital = numero <= capital_fim
            if uf == "SP" and 8000000 <= numero <= 8499999:
                capital = True
            if uf == "GO":
                capital = 74000000 <= numero <= 74899999
            return f"{uf} - {'CAPITAL' if capital else 'INTERIOR'}"
    raise ValueError("CEP fora das faixas disponíveis na tabela histórica.")


def numero(dados, campo, minimo, maximo, padrao=None):
    valor = dados.get(campo, padrao)
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValueError(f"{campo} deve ser um número JSON.")
    valor = Decimal(str(valor))
    if not valor.is_finite() or not Decimal(str(minimo)) <= valor <= Decimal(str(maximo)):
        raise ValueError(f"{campo} deve estar entre {minimo} e {maximo}.")
    return valor


def moeda(valor):
    return float(valor.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def cotar(dados):
    if not isinstance(dados, dict):
        raise ValueError("O corpo deve ser um objeto JSON.")
    campos = {"cep_destino", "peso_kg", "comprimento_cm", "largura_cm", "altura_cm", "margem_percentual"}
    if set(dados) - campos:
        raise ValueError("Campos desconhecidos: " + ", ".join(sorted(set(dados) - campos)))
    regiao = resolver_regiao(dados.get("cep_destino"))
    peso = numero(dados, "peso_kg", 0.01, 30)
    comp = numero(dados, "comprimento_cm", 1, 1000)
    larg = numero(dados, "largura_cm", 1, 1000)
    alt = numero(dados, "altura_cm", 1, 1000)
    margem = numero(dados, "margem_percentual", 0, 100, 35)
    cubico = comp * larg * alt / Decimal(6000)
    # Preserva o comportamento efetivo do HTML: acima de 1 kg cúbico,
    # usa o maior peso. O comentário do HTML sobre 5 kg era divergente.
    cobrado = max(peso, cubico) if cubico > 1 else peso
    tarifado = int(cobrado.to_integral_value(rounding=ROUND_CEILING))
    if tarifado > 30:
        raise ValueError("Peso tarifado acima do limite de 30 kg desta API.")
    especial = max(comp, larg, alt) > 70
    modalidades = []
    for nome, tabela, referencia in [("padrao", "dataPadrao", "PAC"), ("expresso", "dataExpressa", "SEDEX")]:
        tarifa = TABELAS[tabela + ("70" if especial else "")][regiao]
        historico = Decimal(str(tarifa["base"])) + (tarifado - 1) * Decimal(str(tarifa["kg_extra"]))
        base_estimada = historico / Decimal("1.35")
        valor = base_estimada * (1 + margem / 100)
        modalidades.append({
            "modalidade": nome,
            "referencia": referencia,
            "valor": moeda(valor),
            "valor_correios_estimado": moeda(base_estimada),
            "prazo_historico": tarifa["prazo"],
        })
    return {
        "versao_modelo": VERSAO,
        "estimativa_historica": True,
        "moeda": "BRL",
        "cep_origem": ORIGEM,
        "cep_destino": dados["cep_destino"].replace("-", ""),
        "regiao": regiao,
        "peso_cubico_kg": float(cubico.quantize(Decimal("0.0001"))),
        "peso_tarifado_kg": tarifado,
        "dimensao_especial": especial,
        "margem_percentual": float(margem),
        "modalidades": modalidades,
        "avisos": [
            "Estimativa com tabelas históricas; não é cotação oficial ou atual dos Correios.",
            "Modelo simplificado de 2026; não reproduz todas as faixas observadas em 2020.",
            "Capital/interior por faixas aproximadas de CEP; existência do CEP não verificada.",
            "Limites comerciais de dimensões e disponibilidade dos serviços não são verificados.",
        ],
    }
