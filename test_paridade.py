"""Comparação entre runtimes; opcional quando Node.js não estiver instalado."""

import json
from pathlib import Path
import shutil
import subprocess
import unittest

from calculo import FAIXAS, cotar


@unittest.skipUnless(shutil.which("node"), "Node.js não instalado; paridade entre runtimes não executada")
class ParidadeTests(unittest.TestCase):
    def test_5520_cenarios_nos_dois_runtimes(self):
        ceps = set()
        for inicio, fim, uf, capital in FAIXAS:
            ceps.update([inicio, fim])
            if inicio <= capital <= fim:
                ceps.add(capital)
                if capital < fim:
                    ceps.add(capital + 1)
        ceps.update([8000000, 8499999, 74000000, 74899999, 74900000])
        entradas = []
        for cep in sorted(ceps):
            for peso in [0.5, 1.01, 11, 30]:
                for comp, larg, alt in [(20, 15, 10), (71, 1, 1), (30, 20, 20)]:
                    for margem in [0, 35, 12.5, 100]:
                        entradas.append(dict(
                            cep_destino=f"{cep:08d}", peso_kg=peso,
                            comprimento_cm=comp, largura_cm=larg, altura_cm=alt,
                            margem_percentual=margem,
                        ))
        self.assertEqual(len(entradas), 5520)
        resultado = subprocess.run(
            [shutil.which("node"), "-e",
             "const fs = require('node:fs'); const { cotar } = require('./calculo.js'); "
             "const entradas = JSON.parse(fs.readFileSync(0, 'utf8')); "
             "process.stdout.write(JSON.stringify(entradas.map(cotar)));"],
            input=json.dumps(entradas), text=True, capture_output=True, check=True,
            cwd=Path(__file__).resolve().parent, timeout=20,
        )
        respostas = json.loads(resultado.stdout)
        self.assertEqual(len(respostas), len(entradas))
        for entrada, resposta in zip(entradas, respostas):
            with self.subTest(entrada=entrada):
                self.assertEqual(resposta, cotar(entrada))


if __name__ == "__main__":
    unittest.main()
