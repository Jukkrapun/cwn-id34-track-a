FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.128.0 python-multipart==0.0.22 uvicorn==0.40.0
COPY server.py .
USER 65534
CMD ["sh","-c","exec uvicorn server:app --host 0.0.0.0 --port \"$PORT\" --no-access-log"]
