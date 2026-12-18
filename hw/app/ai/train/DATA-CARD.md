# DATA-CARD (แม่แบบ) · RoadCount · hw-34a-5rrb19

ไฟล์ส่งงานจริงคือ `results/train/DATA-CARD.md` ซึ่ง `prepare_data.py` สร้างบนเครื่องที่เช่าในช่วง `setup`
พร้อมจำนวนกรอบต่อคลาสที่นับจากข้อมูลจริง ไฟล์นี้บอกเพียงว่าการ์ดจริงมีอะไรบ้าง และค่าที่รู้ก่อนดาวน์โหลด

## แหล่งข้อมูล

- [`Francesco/vehicles-q0x2v`](https://huggingface.co/datasets/Francesco/vehicles-q0x2v) revision
  `c8685b5cdb5d505fe9e79286a8c532729bcac470` (ตรึงไว้ใน `rc_common.HF_REVISION`)
- ดาวน์โหลดเฉพาะ `data/train-*.parquet` (2,634 ภาพ) และ `data/validation-*.parquet` (458 ภาพ)
  **ไม่ดาวน์โหลดและไม่อ่าน split `test` (966 ภาพ)**
- id = `<train|val>-<image_id 5 หลัก>` · sha256 ใน `split.json` คือ sha256 ของไบต์ภาพเดิม (ไม่ re-encode)

## แปลง 12 category → 3 คลาส (`class-map.json`)

| คลาส | เลขตอนเทรน | `objects.category` (ชื่อเดิม) |
|---|---:|---|
| `car` | 0 | 5 (car) |
| `bus` | 1 | 1 (big bus) · 3 (bus-l-) · 4 (bus-s-) · 7 (small bus) |
| `truck` | 2 | 2 (big truck) · 6 (mid truck) · 8 (small truck) · 9 (truck-l-) · 10 (truck-m-) · 11 (truck-s-) · 12 (truck-xl-) |

category 0 `vehicles` คือ super-category ของ Roboflow จึงไม่อยู่ในตาราง (การ์ดจริงรายงานจำนวนที่พบ ถ้ามี)

## สิ่งที่การ์ดจริงรายงาน

- จำนวนภาพและกรอบ `car` · `bus` · `truck` ของ train และ val · เฉลี่ยคันต่อภาพ · มากสุด · ภาพที่ไม่มีรถ
- การกระจายสถานะจากเฉลย OK / WARN / ALERT (R1–R3 + G7) ของแต่ละ split
- จำนวนกรอบแยกตาม category เดิมทั้ง 13 ค่า
- ตรวจคุณภาพ: ขนาดภาพ · กรอบที่ถูกตัดขอบ · กรอบเล็กกว่า 1 px · ภาพ sha256 ซ้ำภายใน split และข้าม train↔val
- K6: เทียบ sha256 กับ `manifest.csv` ของชุดวัดผลลับเมื่อรันด้วย `--hidden-manifest`

## คำสั่ง

```bash
echo setup > ~/hw/PHASE
python3 ai/train/prepare_data.py --hidden-manifest ~/hidden_eval/manifest.csv
python3 ai/train/prepare_data.py --dry-run      # ซ้อม: 32 ภาพแรกต่อ split -> ~/hw/dryrun/ (ไม่แตะ ~/hw/results)
```
