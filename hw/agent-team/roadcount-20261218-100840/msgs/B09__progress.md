# B09 progress
- 10:2x อ่าน PROBLEM.md §2,3,6,10 · README (nonce, ระยะ M, รูปแบบไฟล์ผล, ข้อควรระวัง) · ref/lab1 แล้ว · SEED=808996918 ตรงสูตร
- กำลังเขียน ai/train/prepare_data.py · train.py · eval_val.py และติดตั้ง venv CPU (/tmp/b09venv) เพื่อซ้อม --dry-run
- เขียนแล้ว: ai/train/rc_common.py · prepare_data.py · train.py · eval_val.py (compile ผ่าน · สูตร status_agreement/WAPE ตรงตัวอย่างใน PROBLEM §6 = 50.0/7.5/0.0/9.1)
- รอ venv เพื่อรัน prepare_data จริง + train.py --dry-run
- 10:4x รอบ 2: แก้ train.py ให้เข้ากับ Ultralytics 8.4.245 (loss_items เป็น dict · final_eval เรียก on_fit_epoch_end ซ้ำ → ข้าม · นับ step จาก optimizer_step จริง · --resume ตัดบรรทัดของ epoch ที่ค้าง) · prepare_data --dry-run (stream 32 แถว/split) · requirements.txt · DATA-CARD.md (แม่แบบ)
- ทดสอบใน HW_HOME=/tmp/b09hw: prepare --dry-run 85 วิ · train --dry-run 58 วิ · eval_val run --local baseline/trained + score ผ่าน · สูตร §6 = 50.0/7.5/0.0/9.1 · ค่าขอบ R1–R3 12 จุดตรง · py_compile ผ่านทุกไฟล์ · ลบไฟล์ทดสอบแล้ว
