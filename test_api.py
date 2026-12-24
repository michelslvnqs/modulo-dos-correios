import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from api import Handler
from calculo import TABELAS, cotar, resolver_regiao

EXEMPLO = {"cep_destino": "47300-000", "peso_kg": 0.5, "comprimento_cm": 20, "largura_cm": 15, "altura_cm": 10}


class CalculoTests(unittest.TestCase):
    def test_exemplo_do_html(self):
        resultado = cotar(EXEMPLO)
        self.assertEqual(resultado["regiao"], "BA - INTERIOR")
        self.assertEqual(resultado["peso_tarifado_kg"], 1)
        self.assertEqual([m["valor"] for m in resultado["modalidades"]], [32.52, 63.97])

    def test_degrau_peso(self):
        resultado = cotar({**EXEMPLO, "peso_kg": 1.01})
        self.assertEqual(resultado["peso_tarifado_kg"], 2)
        self.assertEqual(resultado["modalidades"][0]["valor"], 43.61)

    def test_margem_configuravel(self):
        for margem, valor in [(0, 24.09), (35, 32.52), (100, 48.18)]:
            with self.subTest(margem=margem):
                resultado = cotar({**EXEMPLO, "margem_percentual": margem})
                self.assertEqual(resultado["modalidades"][0]["valor"], valor)

    def test_limiar_dimensao(self):
        normal = cotar({**EXEMPLO, "comprimento_cm": 70, "largura_cm": 1, "altura_cm": 1})
        especial = cotar({**EXEMPLO, "comprimento_cm": 71, "largura_cm": 1, "altura_cm": 1})
        self.assertFalse(normal["dimensao_especial"])
        self.assertTrue(especial["dimensao_especial"])
        self.assertEqual(especial["modalidades"][0]["valor"], 111.52)

    def test_cubagem_legada(self):
        resultado = cotar({**EXEMPLO, "comprimento_cm": 30, "largura_cm": 20, "altura_cm": 20})
        self.assertEqual(resultado["peso_cubico_kg"], 2)
        self.assertEqual(resultado["peso_tarifado_kg"], 2)

    def test_regioes_e_faixa_sp_corrigida(self):
        for cep, regiao in [("10000000", "SP - INTERIOR"), ("08000000", "SP - CAPITAL"), ("74000000", "GO - CAPITAL"), ("72800000", "GO - INTERIOR"), ("73000000", "DF - CAPITAL"), ("69400000", "AM - INTERIOR")]:
            with self.subTest(cep=cep):
                self.assertEqual(resolver_regiao(cep), regiao)

    def test_todas_as_tabelas_compartilham_as_regioes(self):
        regioes = set(TABELAS["dataPadrao"])
        self.assertEqual(len(regioes), 53)
        for tabela in TABELAS.values():
            self.assertEqual(set(tabela), regioes)

    def test_validacao(self):
        casos = [None, [], {}, {**EXEMPLO, "cep_destino": "47300"},
                 {**EXEMPLO, "cep_destino": "00000000"}, {**EXEMPLO, "peso_kg": True},
                 {**EXEMPLO, "peso_kg": "1"}, {**EXEMPLO, "peso_kg": 0},
                 {**EXEMPLO, "peso_kg": float("nan")}, {**EXEMPLO, "peso_kg": float("inf")},
                 {**EXEMPLO, "peso_kg": 31}, {**EXEMPLO, "largura_cm": -1},
                 {**EXEMPLO, "comprimento_cm": 100, "largura_cm": 100, "altura_cm": 100},
                 {**EXEMPLO, "margem_percentual": 101}, {**EXEMPLO, "cep_origem": "30000000"}]
        for caso in casos:
            with self.subTest(caso=caso):
                with self.assertRaises(ValueError):
                    cotar(caso)


class HTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=3)
        try:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def test_cotacao_http(self):
        status, body = self.request("POST", "/v1/cotacoes", json.dumps(EXEMPLO), {"Content-Type": "application/json"})
        self.assertEqual(status, 200)
        self.assertEqual(body["modalidades"][0]["valor"], 32.52)
        self.assertTrue(body["estimativa_historica"])

    def test_rotas(self):
        for path in ["/", "/health", "/v1/regioes"]:
            self.assertEqual(self.request("GET", path)[0], 200)
        self.assertEqual(self.request("GET", "/nao-existe")[0], 404)
        self.assertEqual(self.request("GET", "/v1/cotacoes")[0], 405)
        self.assertEqual(self.request("POST", "/nao-existe")[0], 404)

    def test_erros_http(self):
        for body, headers, esperado in [
            ("{}", {"Content-Type": "text/plain"}, 415),
            ("{", {"Content-Type": "application/json"}, 400),
            ("{}", {"Content-Type": "application/json"}, 422),
            ("[]", {"Content-Type": "application/json"}, 422),
            (" " * 4097, {"Content-Type": "application/json"}, 413),
            ("{}", {"Content-Type": "application/json", "Content-Length": "-1"}, 400),
            (json.dumps({**EXEMPLO, "peso_kg": float("nan")}), {"Content-Type": "application/json"}, 422),
        ]:
            with self.subTest(esperado=esperado, body=body[:40]):
                status, response = self.request("POST", "/v1/cotacoes", body, headers)
                self.assertEqual(status, esperado)
                self.assertIn("erro", response)


if __name__ == "__main__":
    unittest.main()
