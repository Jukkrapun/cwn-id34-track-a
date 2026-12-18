"""Stateless mock for the RoadCount multipart detection contract."""
import asyncio
import os
import re

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile

app = FastAPI()
DELAY = int(os.getenv("MOCK_DELAY_MS", "200")) / 1000


@app.get("/health")
async def health():
    return {"status": "ready"}


@app.post("/v1/detect")
async def detect(image: UploadFile = File(...), name: str = Form(...),
                 x_attempt: int = Header(1)):
    if image.size is not None and image.size > 5242880:
        raise HTTPException(413, "Image too large")
    await asyncio.sleep(DELAY)
    if "poison" in name or ("fail2" in name and x_attempt <= 2):
        raise HTTPException(500, "Simulated upstream failure")
    match = re.match(r"^c(\d+)_b(\d+)_t(\d+)", name)
    counts = tuple(map(int, match.groups())) if match else (5, 0, 0)
    # Bound the synthetic response even for an untrusted, numeric filename.
    if sum(counts) > 10000:
        raise HTTPException(422, "Too many simulated boxes")
    boxes = [{"cls": cls, "conf": 0.9, "xyxy": [0, 0, 1, 1]}
             for cls, n in zip(("car", "bus", "truck"), counts) for _ in range(n)]
    return {"boxes": boxes, "conf_threshold": 0.25, "imgsz": 640}
