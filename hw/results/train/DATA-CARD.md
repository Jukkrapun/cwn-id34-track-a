# DATA-CARD · RoadCount · hw-34a-5rrb19

- แหล่งข้อมูล: [`Francesco/vehicles-q0x2v`](https://huggingface.co/datasets/Francesco/vehicles-q0x2v) revision `c8685b5cdb5d505fe9e79286a8c532729bcac470`
- ใช้เฉพาะ split `train` (ชุดเทรน) และ `validation` (เลือก checkpoint และ `conf_threshold`) · **ไม่ดาวน์โหลดและไม่ใช้ split `test`**
- สร้างเมื่อ 2026-12-19T04:04:46.101Z ด้วย `ai/train/prepare_data.py` · id = `<split>-<image_id 5 หลัก>` · sha256 ใน `split.json` คือ sha256 ของไฟล์ภาพเดิม (ไม่ re-encode)

## จำนวนภาพและกรอบต่อคลาส

| split | ภาพ | car | bus | truck | กรอบรวม | เฉลี่ยคันต่อภาพ | มากสุด | ภาพไม่มีรถ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| train | 2,634 | 19,083 | 1,134 | 11,688 | 31,905 | 12.1 | 41 | 1 |
| val | 458 | 4,021 | 149 | 2,052 | 6,222 | 13.6 | 34 | 4 |

## สถานะจากเฉลย (R1–R3 + G7)

| split | OK | WARN | ALERT |
|---|---:|---:|---:|
| train | 890 (33.8%) | 1416 (53.8%) | 328 (12.5%) |
| val | 188 (41.0%) | 214 (46.7%) | 56 (12.2%) |

## แปลง 12 category → 3 คลาส (`class-map.json`)

| category | ชื่อเดิม | คลาสที่ใช้ | กรอบใน train | กรอบใน val |
|---:|---|---|---:|---:|
| 0 | vehicles | ไม่นับ | 0 | 0 |
| 1 | big bus | bus | 433 | 110 |
| 2 | big truck | truck | 1822 | 648 |
| 3 | bus-l- | bus | 390 | 0 |
| 4 | bus-s- | bus | 120 | 16 |
| 5 | car | car | 19083 | 4021 |
| 6 | mid truck | truck | 359 | 87 |
| 7 | small bus | bus | 191 | 23 |
| 8 | small truck | truck | 3294 | 827 |
| 9 | truck-l- | truck | 1701 | 144 |
| 10 | truck-m- | truck | 2760 | 283 |
| 11 | truck-s- | truck | 1111 | 31 |
| 12 | truck-xl- | truck | 641 | 32 |

## ตรวจคุณภาพข้อมูล

- train: ขนาดภาพ {'640x640': 2634} · กรอบที่ถูกตัดขอบภาพ 0 · กรอบเล็กกว่า 1 px (นับในเฉลยแต่ไม่เขียน label) 0 · category ที่ไม่อยู่ใน map 0 · width/height ไม่ตรงคอลัมน์ 0
- val: ขนาดภาพ {'640x640': 458} · กรอบที่ถูกตัดขอบภาพ 0 · กรอบเล็กกว่า 1 px (นับในเฉลยแต่ไม่เขียน label) 0 · category ที่ไม่อยู่ใน map 0 · width/height ไม่ตรงคอลัมน์ 0
- ภาพ sha256 ซ้ำภายใน split เดียวกัน: train 0 · val 0 · ซ้ำข้าม train↔val: 0
- เทียบ sha256 กับชุดวัดผลลับ (`manifest.csv` 200 รายการ): ซ้ำ 0 รายการ

## ไฟล์

- `split.json` · `class-map.json` · `DATA-CARD.md` (โฟลเดอร์นี้)
- `data.yaml` · `truth.json` · `images/` · `labels/` ใน data dir (ไม่ commit)
