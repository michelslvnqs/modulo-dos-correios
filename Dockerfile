FROM python:3.12-slim
WORKDIR /app
COPY api.py calculo.py tarifas.json faixas.json ./
ENV HOST=0.0.0.0 PORT=8000 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER 10001:10001
EXPOSE 8000
CMD ["python", "api.py"]
