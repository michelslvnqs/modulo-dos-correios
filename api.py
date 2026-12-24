"""API HTTP sem dependências externas. Execute: python3 api.py."""

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from calculo import TABELAS, VERSAO, cotar

MAX_BODY = 4096


class Handler(BaseHTTPRequestHandler):
    # Evita expor o runtime no cabeçalho Server.
    server_version = "TerraProtegeAPI/1.0"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def responder(self, status, corpo):
        conteudo = json.dumps(corpo, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(conteudo)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(conteudo)

    def rota(self):
        return urlsplit(self.path).path

    def do_GET(self):
        rota = self.rota()
        if rota == "/health":
            self.responder(200, {"status": "ok", "versao_modelo": VERSAO})
        elif rota == "/v1/regioes":
            self.responder(200, {"regioes": sorted(TABELAS["dataPadrao"]), "aproximadas": True})
        elif rota == "/":
            self.responder(200, {
                "nome": "Módulo dos Correios Terra Protege",
                "versao_modelo": VERSAO,
                "rotas": {"GET /health": "Estado do serviço", "GET /v1/regioes": "Regiões históricas", "POST /v1/cotacoes": "Estimar frete"},
                "exemplo": {"cep_destino": "47300-000", "peso_kg": 0.5, "comprimento_cm": 20, "largura_cm": 15, "altura_cm": 10},
                "aviso": "Estimativas históricas, sem integração com a API oficial dos Correios.",
            })
        elif rota == "/v1/cotacoes":
            self.responder(405, {"erro": "Use POST para calcular uma cotação."})
        else:
            self.responder(404, {"erro": "Rota não encontrada."})

    def do_POST(self):
        if self.rota() != "/v1/cotacoes":
            self.responder(404, {"erro": "Rota não encontrada."})
            return
        if self.headers.get("Transfer-Encoding"):
            self.responder(400, {"erro": "Envie Content-Length; Transfer-Encoding não é suportado."})
            return
        if self.headers.get_content_type() != "application/json":
            self.responder(415, {"erro": "Use Content-Type: application/json."})
            return
        comprimentos = self.headers.get_all("Content-Length", [])
        if len(comprimentos) != 1 or not comprimentos[0].isascii() or not comprimentos[0].isdigit():
            self.responder(400, {"erro": "Content-Length ausente ou inválido."})
            return
        # Compara o tamanho da representação antes de converter valores enormes.
        texto_tamanho = comprimentos[0].lstrip("0") or "0"
        if len(texto_tamanho) > 4 or int(texto_tamanho) > MAX_BODY:
            self.responder(413, {"erro": "Corpo limitado a 4096 bytes."})
            return
        tamanho = int(texto_tamanho)
        try:
            bruto = self.rfile.read(tamanho)
            if len(bruto) != tamanho:
                raise ValueError("Corpo incompleto.")
            dados = json.loads(bruto.decode("utf-8"))
        except (ValueError, UnicodeError, RecursionError):
            self.responder(400, {"erro": "JSON inválido ou incompleto."})
            return
        except TimeoutError:
            self.responder(408, {"erro": "Tempo de leitura excedido."})
            return
        try:
            resultado = cotar(dados)
        except ValueError as exc:
            self.responder(422, {"erro": str(exc)})
            return
        self.responder(200, resultado)


def main():
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    with ThreadingHTTPServer((host, port), Handler) as servidor:
        print(f"API em http://{host}:{port}", flush=True)
        try:
            servidor.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
