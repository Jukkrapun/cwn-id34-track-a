# Live Training Dashboard (README ขั้นที่ 4)

หน้า 1280 × 720 มี 4 ช่อง: 1 Vast.ai Instances (ภาพที่เบลอแล้ว) · 2 nvidia-smi ของ GPU 2 ใบ (ทุก 2 วินาที) ·
3 train loss / val loss และ mAP50 บน validation (`train-log.csv` · `val-log.csv`) ·
4 ความคืบหน้าช่วง `eval` (ตอบแล้ว ÷ ทั้งหมด · error · จำนวนคำตอบต่อ upstream ของ `baseline_predictions.jsonl`
`predictions.jsonl` และ `val_predictions.jsonl`) · มุมบนมีนาฬิกา UTC · nonce · sha ของ `~/evidence` · `phase`

| ไฟล์ | รันที่ | หน้าที่ |
|---|---|---|
| `agent.py` | เครื่องที่เช่า | `GET 127.0.0.1:8765/state` อ่าน nvidia-smi, `~/hw/results/train/*.csv`, `~/hw/results/quality/*.jsonl`, `~/hw/PHASE` (อ่านอย่างเดียว) |
| `serve.py` | เครื่องเรา | เสิร์ฟ `index.html` ที่ `127.0.0.1:8766` · proxy `/state` ผ่าน SSH tunnel · `/vast.jpg` |
| `capture.py` | เครื่องเรา | Playwright ทุก 20 วินาที: เบลออีเมล/ยอดเงิน/API key บนหน้า Vast แล้วจับ → จับหน้า dashboard JPEG q70 → `scp` ขึ้นเครื่องที่เช่า |
| `make_timelapse.sh` | เครื่องที่เช่า | รวม `train_%04d.jpg` / `eval_%04d.jpg` เป็น MP4 1 fps (≤ 10 MB) |

```bash
# เครื่องที่เช่า
nohup python3 ~/hw/app/dashboard/agent.py --port 8765 > ~/dashboard-agent.log 2>&1 &
# เครื่องเรา
ssh -N -L 8765:127.0.0.1:8765 -p <ssh_port> root@<host> &
python3 app/dashboard/serve.py --port 8766 &
python3 app/dashboard/capture.py --storage-state ~/.vast-state.json --remote root@<host> --ssh-port <ssh_port>
# เครื่องที่เช่า ก่อน teardown
bash ~/hw/app/dashboard/make_timelapse.sh
```

`capture.py --phase auto` จับภาพเฉพาะตอน `~/hw/PHASE` เป็น `train` หรือ `eval` และตั้งชื่อตาม phase ·
storage state ของ Vast.ai คือข้อมูลล็อกอิน ห้าม commit · ถ้าเบลอไม่สำเร็จ (ยังเห็นอีเมลหรือ key) จะไม่บันทึกภาพ Vast รอบนั้น
